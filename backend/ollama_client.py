import json
import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from . import config

_client = None
_ollama_process = None
_start_lock = asyncio.Lock()


def _get_client():
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            base_url=config.OLLAMA_HOST,
            timeout=httpx.Timeout(180.0, connect=5.0),
        )
    return _client


async def close():
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def ping():
    try:
        return (await _get_client().get("/api/tags")).status_code == 200
    except httpx.HTTPError:
        return False


def _ollama_executable():
    found = shutil.which("ollama")
    if found:
        return found
    if sys.platform == "win32":
        candidates = [
            Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe",
            Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Ollama" / "ollama.exe",
        ]
        return next((str(path) for path in candidates if path.is_file()), None)
    return None


def is_installed():
    return _ollama_executable() is not None


def is_starting():
    return _ollama_process is not None and _ollama_process.poll() is None


def _can_start_local_ollama():
    try:
        host = urlsplit(config.OLLAMA_HOST)
        port = host.port or 11434
        return host.scheme in {"http", "https"} and host.hostname in {"127.0.0.1", "localhost", "::1"} and 1024 <= port <= 65535
    except ValueError:
        return False


async def ensure_running():
    """Start the installed local Ollama server on demand and wait briefly for its API."""
    global _ollama_process
    if await ping():
        return True
    if not _can_start_local_ollama():
        return False

    async with _start_lock:
        if await ping():
            return True
        if _ollama_process is None or _ollama_process.poll() is not None:
            executable = _ollama_executable()
            if not executable:
                return False
            environment = os.environ.copy()
            host = urlsplit(config.OLLAMA_HOST)
            environment["OLLAMA_HOST"] = f"{host.hostname}:{host.port or 11434}"
            environment["OLLAMA_MODELS"] = str(config.OLLAMA_MODELS_DIR)
            options = {
                "stdin": subprocess.DEVNULL,
                "stdout": subprocess.DEVNULL,
                "stderr": subprocess.DEVNULL,
                "env": environment,
            }
            if sys.platform == "win32":
                options["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            try:
                _ollama_process = subprocess.Popen([executable, "serve"], **options)
            except OSError:
                _ollama_process = None
                return False

        for _ in range(90):
            if await ping():
                return True
            if _ollama_process is None or _ollama_process.poll() is not None:
                _ollama_process = None
                return False
            await asyncio.sleep(0.5)
        return await ping()


async def list_models():
    try:
        response = await _get_client().get("/api/tags")
        _raise_for_response(response)
        return response.json().get("models", [])
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Ollama ({config.OLLAMA_HOST}). Is it running? ({exc})") from exc



async def pull_model(name):
    """Yield Ollama's newline-delimited pull progress without buffering the download."""
    client = _get_client()
    async with client.stream("POST", "/api/pull", json={"model": name, "stream": True}, timeout=None) as response:
        if response.status_code >= 400:
            detail = (await response.aread()).decode("utf-8", errors="replace")[:500]
            raise RuntimeError(f"Ollama pull failed ({response.status_code}): {detail}")
        async for line in response.aiter_lines():
            if line:
                yield line

def _model_available(installed, name):
    def canonical(model_name):
        model_name = model_name.strip()
        return model_name if ":" in model_name else f"{model_name}:latest"

    requested = canonical(name)
    names = [
        item.get("name", "") if isinstance(item, dict) else str(item)
        for item in installed
    ]
    return any(canonical(candidate) == requested for candidate in names if candidate)


def _raise_for_response(response, model=None):
    if response.status_code < 400:
        return
    try:
        body = response.text[:300]
    except Exception:
        body = ""
    if response.status_code == 404 and "model" in body.lower():
        missing = model or config.CHAT_MODEL
        raise RuntimeError(f"Ollama model '{missing}' not found. Run: ollama pull {missing}")
    raise RuntimeError(f"Ollama error {response.status_code}: {body}")


async def _check_model():
    models = await list_models()
    if not _model_available(models, config.CHAT_MODEL):
        raise RuntimeError(
            f"Ollama model '{config.CHAT_MODEL}' not found. Run: ollama pull {config.CHAT_MODEL}"
        )


async def chat(system, user, json_mode=False, temperature=0.4):
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    result = await chat_messages(messages, temperature=temperature, json_mode=json_mode)
    return result.get("content", "")


async def chat_messages(messages, tools=None, temperature=0.4, json_mode=False, tool_choice=None):
    await _check_model()
    payload = {
        "model": config.CHAT_MODEL,
        "messages": messages,
        "stream": False,
        "options": {"temperature": temperature},
    }
    if tools:
        payload["tools"] = tools
    if tool_choice:
        payload["tool_choice"] = tool_choice
    if json_mode:
        payload["format"] = "json"
    try:
        response = await _get_client().post("/api/chat", json=payload)
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Ollama ({config.OLLAMA_HOST}). Is it running? ({exc})") from exc
    _raise_for_response(response)
    message = response.json().get("message", {})
    tool_calls = []
    for call in message.get("tool_calls", []) or []:
        function = call.get("function", {})
        tool_calls.append(
            {
                "function": {
                    "name": function.get("name", ""),
                    "arguments": function.get("arguments", {}),
                }
            }
        )
    return {"content": message.get("content", "") or "", "tool_calls": tool_calls}


async def stream_chat_messages(messages, temperature=0.7):
    payload = {
        "model": config.CHAT_MODEL,
        "messages": messages,
        "stream": True,
        "keep_alive": "10m",
        "options": {"temperature": temperature, "num_predict": 160},
    }
    try:
        async with _get_client().stream("POST", "/api/chat", json=payload) as response:
            if response.status_code >= 400:
                body = (await response.aread()).decode(errors="replace")[:500]
                if response.status_code == 404 and "model" in body.lower():
                    raise RuntimeError(
                        f"Ollama model '{config.CHAT_MODEL}' not found. Run: ollama pull {config.CHAT_MODEL}"
                    )
                raise RuntimeError(f"Ollama error {response.status_code}: {body}")
            async for line in response.aiter_lines():
                if not line:
                    continue
                try:
                    chunk = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if chunk.get("error"):
                    raise RuntimeError(str(chunk["error"]))
                content = chunk.get("message", {}).get("content", "")
                if content:
                    yield content
                if chunk.get("done"):
                    break
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Ollama ({config.OLLAMA_HOST}). Is it running? ({exc})") from exc


async def embed(text):
    client = _get_client()
    try:
        response = await client.post("/api/embed", json={"model": config.EMBED_MODEL, "input": text})
        if response.status_code < 400:
            data = response.json().get("embeddings", [])
            if data:
                return data[0]
    except httpx.HTTPError:
        response = None
    try:
        response = await client.post(
            "/api/embeddings", json={"model": config.EMBED_MODEL, "prompt": text}
        )
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Could not reach Ollama ({config.OLLAMA_HOST}). Is it running? ({exc})") from exc
    if response.status_code >= 400:
        _raise_for_response(response, config.EMBED_MODEL)
    embedding = response.json().get("embedding")
    if not embedding:
        raise RuntimeError("Ollama returned no embedding")
    return embedding

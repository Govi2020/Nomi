class TalkCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.parts = []
    this.length = 0
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0]
    const output = outputs[0]?.[0]
    if (input) {
      const copy = input.slice()
      this.parts.push(copy)
      this.length += copy.length
      if (this.length >= 4096) {
        const block = new Float32Array(this.length)
        let offset = 0
        for (const part of this.parts) {
          block.set(part, offset)
          offset += part.length
        }
        this.parts = []
        this.length = 0
        this.port.postMessage(block, [block.buffer])
      }
    }
    if (output) output.fill(0)
    return true
  }
}

registerProcessor('talk-capture', TalkCapture)

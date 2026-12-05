import { OnboardingScreen, type OnboardingStep } from './OnboardingScreen'

export function OnboardingModal({ step, onClose }: { step: OnboardingStep | null; onClose: () => void }) {
  if (!step) return null
  return <OnboardingScreen key={step} initialStep={step} onFinish={onClose} onClose={onClose} />
}

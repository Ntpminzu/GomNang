import { VerifierShell } from '@/presentation/layouts/VerifierShell.tsx'
import { VerifierGate } from '@/presentation/modules/verification/components/VerifierGate.tsx'

export default function VerifierLayout({ children }: { children: React.ReactNode }) {
  return <VerifierShell><VerifierGate>{children}</VerifierGate></VerifierShell>
}

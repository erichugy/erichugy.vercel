import ZenSandbox from "@/ui/components/sandbox/ZenSandbox";

export const metadata = {
  title: "Sandbox | Eric Huang",
  description: "A small zen sand garden to rake.",
};

export default function SandboxPage() {
  return (
    <main className="zen bg-zen-backdrop fixed inset-0 overflow-hidden">
      <ZenSandbox />
    </main>
  );
}

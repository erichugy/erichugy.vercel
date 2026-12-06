import ZenSandbox from "@/components/sandbox/ZenSandbox";

export const metadata = {
  title: "Sandbox | Eric Huang",
  description: "A small zen sand garden to rake.",
};

export default function SandboxPage() {
  return (
    <main className="fixed inset-0 overflow-hidden bg-[radial-gradient(ellipse_at_50%_45%,#f5f2ec_0%,#ece7de_55%,#e1dacd_100%)]">
      <ZenSandbox />
    </main>
  );
}

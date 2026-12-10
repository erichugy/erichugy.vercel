import ZenSandbox from "@/ui/components/sandbox/ZenSandbox";

export default function Page() {
  return (
    <main className="zen bg-zen-backdrop fixed inset-0 overflow-hidden">
      <ZenSandbox variant="home" />
    </main>
  );
}

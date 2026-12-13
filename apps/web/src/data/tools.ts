export interface Tool {
  title: string;
  description: string;
  href: string;
  techStack: readonly string[];
  icon: string;
  gradient: string;
}

export const TOOLS: readonly Tool[] = [
  {
    title: "Request Bin",
    description:
      "A lightweight request inspection tool that captures incoming HTTP requests and displays them with syntax-highlighted headers, body, and query parameters. Send requests to your unique endpoint and watch them appear in real-time.",
    href: "/archived/requests",
    techStack: ["Next.js", "TypeScript", "Zod"],
    icon: "🔍",
    gradient: "from-cyan-500/20 to-blue-500/20",
  },
];

import type { NavLink, SocialLink } from "@/types/navigation";

export type { NavLink, SocialLink } from "@/types/navigation";

export const NAV_LINKS: NavLink[] = [
  { label: "Home", href: "/archived" },
  { label: "Experience", href: "/archived/experience" },
  { label: "Projects", href: "/archived/projects" },
  { label: "Tools", href: "/archived/tools" },
  { label: "Hobbies", href: "/archived/hobbies" },
  { label: "Contact", href: "/archived/contact" },
];

export const SOCIAL_LINKS: SocialLink[] = [
  { name: "LinkedIn", href: "https://www.linkedin.com/in/erichugy/", icon: "in" },
  { name: "GitHub", href: "https://github.com/erichugy/", icon: "github" },
];

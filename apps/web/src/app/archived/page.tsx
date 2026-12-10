import Footer from "@/app/archived/_components/Footer";
import Navbar from "@/app/archived/_components/navbar";

import ExperiencePreview from "./_home/ExperiencePreview";
import FeaturedProjects from "./_home/FeaturedProjects";
import Hero from "./_home/Hero";

export default function Page() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <ExperiencePreview />
        <FeaturedProjects />
      </main>
      <Footer />
    </>
  );
}

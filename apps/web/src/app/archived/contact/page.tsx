import Footer from "@/app/archived/_components/Footer";
import Navbar from "@/app/archived/_components/navbar";

import ContactForm from "./ContactForm";

export const metadata = {
  title: "Contact | Eric Huang",
  description: "Get in touch with Eric Huang.",
};

export default function ContactPage() {
  return (
    <>
      <Navbar />
      <main>
        <ContactForm />
      </main>
      <Footer />
    </>
  );
}

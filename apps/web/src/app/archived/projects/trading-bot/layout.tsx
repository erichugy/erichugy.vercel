import Footer from "@/app/archived/_components/Footer";
import Navbar from "@/app/archived/_components/navbar";

export default function TradingBotLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Navbar />
      {children}
      <Footer />
    </>
  );
}

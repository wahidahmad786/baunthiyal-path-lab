import Link from 'next/link';
import { LegalLinks } from './legal-links';
import { ArrowRight, FlaskConical, HeartPulse, ShieldCheck, Users } from 'lucide-react';
export default function PublicHome() {
  return (
    <div className="lab-home">
      <header className="lab-home-header">
        <Link href="/" className="public-brand">
          <img src="/logo.svg" width={48} height={48} alt="Baunthiyal Path Lab" />
          <div>
            <strong>Baunthiyal Path Lab</strong>
            <span>Your Health, Our Priority</span>
          </div>
        </Link>
        <Link href="/login/" className="button primary">
          Sign in <ArrowRight size={16} />
        </Link>
      </header>
      <main className="lab-home-main">
        <div className="lab-home-copy">
          <h1>
            Your lab’s
            <br />
            <em>WhatsApp workspace.</em>
          </h1>
          <p>
            Manage conversations, coordinate bookings and share health packages with patients who
            choose to hear from your lab.
          </p>
          <Link href="/login/" className="button primary">
            Open workspace <ArrowRight size={18} />
          </Link>
        </div>
        <img
          className="lab-photo"
          src="/laboratory.webp"
          alt="Laboratory staff working at a diagnostic bench"
          width="1080"
          height="720"
        />
      </main>
      <div className="lab-home-benefits">
        <div>
          <FlaskConical size={22} />
          <strong>Bookings</strong>
          <span>Track requests and confirmed visits.</span>
        </div>
        <div>
          <HeartPulse size={22} />
          <strong>Campaigns</strong>
          <span>Prepare offers and seasonal drafts.</span>
        </div>
        <div>
          <ShieldCheck size={22} />
          <strong>WhatsApp inbox</strong>
          <span>Manage conversations and quick replies.</span>
        </div>
      </div>
      <footer className="lab-home-footer">
        © {new Date().getFullYear()} Baunthiyal Path Lab · Your Health, Our Priority
        <LegalLinks />
      </footer>
    </div>
  );
}

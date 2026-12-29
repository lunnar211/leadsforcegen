import Reveal from "@/components/Reveal";

export const metadata = { title: "Privacy Policy" };

export default function Privacy() {
  return (
    <Reveal className="mx-auto max-w-3xl px-4 py-12 text-muted">
      <h1 className="text-2xl font-bold text-fg">Privacy Policy</h1>
      <p className="mt-2 text-xs text-muted">Last updated: 2026-12-29</p>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p><strong className="text-fg">What we collect about businesses.</strong> LeadsForceGen collects only publicly available business information — company name, business address, business phone, business email, website, and opening hours — from public sources such as business websites, OpenStreetMap and public registries. We do not collect personal data of private individuals, and we never use leaked, breached or stolen data.</p>
        <p><strong className="text-fg">What we collect about users.</strong> Account email, plan and usage data needed to run the service, and payment records handled by our payment providers. Passwords are stored by our auth provider (Supabase), never in plain text on our side.</p>
        <p><strong className="text-fg">Analytics (optional).</strong> If enabled by the site owner and you accept cookies, we count page views with PostHog (path only — no query strings, no account identity, no session recording, no ad tracking; Do Not Track is respected). Declining cookies turns this off completely. Card payments may be processed by Dodo Payments (merchant of record) on their hosted checkout; card details never touch this site.</p>
        <p><strong className="text-fg">Advertising.</strong> This site uses Google AdSense to show advertisements on public pages, which helps support the free plan. Google and its partners may use cookies (including the DoubleClick cookie) to serve ads based on your visits to this and other websites. You can opt out of personalised advertising at <a className="underline" href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">Google Ads Settings</a>, and learn how Google uses data from sites that use its services at <a className="underline" href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">policies.google.com/technologies/partner-sites</a>. Your browser settings also let you block or delete cookies.</p>
        <p><strong className="text-fg">Cookies.</strong> Essential cookies keep you signed in and remember your theme and cookie choice. Optional analytics cookies load only if you accept them in the cookie banner; declining turns analytics off completely and changes nothing about lead search.</p>
        <p><strong className="text-fg">How it is used.</strong> To provide lead search, scoring and exports to the account holder. We do not sell account data.</p>
        <p><strong className="text-fg">Removal.</strong> Any business can be removed from all future results at any time via the <a className="underline" href="/unsubscribe">unsubscribe page</a>.</p>
        <p><strong className="text-fg">Contact.</strong> The site owner can be reached at dipeshkarki8292@gmail.com for privacy questions and removal requests.</p>
      </div>
    </Reveal>
  );
}

import Link from "next/link";
import Reveal from "@/components/Reveal";

export const metadata = {
  title: "About",
  description:
    "About LeadsForceGen, the AI lead generation tool created and owned by Dipesh Karki from Nepal.",
  authors: [{ name: "Dipesh Karki", url: "https://github.com/lunnar211" }],
  creator: "Dipesh Karki",
  publisher: "Dipesh Karki",
};

export default function About() {
  return (
    <Reveal className="mx-auto max-w-3xl px-4 py-12 text-muted">
      <h1 className="text-2xl font-bold text-fg">About LeadsForceGen</h1>
      <div className="mt-6 space-y-4 text-sm leading-6">
        <p>
          LeadsForceGen is an AI lead generation tool that finds public B2B
          business leads by industry and city — dentists, restaurants, hotels, clinics,
          schools, agencies and hundreds more categories. Search, score and
          export real businesses, then reach out with AI-generated outreach
          messages.
        </p>
        <p>
          <strong className="text-fg">Real business data.</strong> Leads come
          from public business data built on Overture Maps, OpenStreetMap and
          the public websites of the businesses themselves. Coverage varies by
          city and industry, and some searches honestly return few or no
          results rather than invented companies. Every lead shows what is
          known about it so you can verify it before outreach.
          LeadsForceGen never sells personal phone numbers or personal
          emails, and never scrapes social media or Google.
        </p>
        <p>
          <strong className="text-fg">Who it is for.</strong> Sales teams,
          agencies, freelancers and founders who need a steady pipeline of
          real prospects — without buying stale lead lists or doing manual
          research for hours.
        </p>
        <p>
          <strong className="text-fg">Plans.</strong> Free: 30 leads per day.
          Pro: $19 per month, with larger searches, Excel and CSV export,
          and full AI outreach, subject to a fair-use daily limit stated on
          the pricing page.
        </p>
        <p>
          <strong className="text-fg">Who built it.</strong> LeadsForceGen was
          created and is owned by Dipesh Karki, a developer from Nepal. His
          public work is on{" "}
          <a className="font-semibold text-accent-text underline" href="https://github.com/lunnar211" target="_blank" rel="noopener noreferrer">
            GitHub (@lunnar211)
          </a>
          .
        </p>
        <p>
          <strong className="text-fg">How scoring works.</strong> Each lead is
          scored on how complete and contactable its public record is — a
          business with a working website, a public email and a phone number
          scores higher than a name alone, and a lead with no email is capped
          so it never looks better than it is. The score is a sorting aid,
          not a promise that a business will reply: always open the
          business&apos;s own website and check the details before you write,
          as explained in our{" "}
          <Link className="font-semibold text-accent-text underline" href="/blog/how-to-verify-a-business-before-you-call-or-email">verification guide</Link>.
        </p>
        <p>
          <strong className="text-fg">Responsible outreach.</strong> Public
          data does not mean unlimited permission to spam. The{" "}
          <Link className="font-semibold text-accent-text underline" href="/blog">blog guides</Link>{" "}
          cover writing a first email that earns a reply, checking whether an
          address is real, following up without spamming, and the privacy
          basics every sender should follow — including honouring opt-outs
          immediately. Any business can remove itself from future results at
          any time on the{" "}
          <Link className="font-semibold text-accent-text underline" href="/unsubscribe">remove a business</Link>{" "}
          page.
        </p>
        <p>
          Read the <Link className="font-semibold text-accent-text underline" href="/privacy">Privacy Policy</Link> and{" "}
          <Link className="font-semibold text-accent-text underline" href="/terms">Terms of Service</Link> for
          how data is handled and what the service may be used for. To get
          started, <Link className="font-semibold text-accent-text underline" href="/signup">create a free account</Link> or
          see <Link className="font-semibold text-accent-text underline" href="/pricing">pricing</Link>.
        </p>
      </div>
    </Reveal>
  );
}

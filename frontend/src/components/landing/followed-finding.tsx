import { CheckIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DiffLines } from "@/components/pull-requests/file-diff";
import { Badge } from "@/components/ui/badge";

interface Step {
  title: string;
  text: string;
  /** What this step leaves behind for the example. */
  trace: ReactNode;
}

const STEPS: Step[] = [
  {
    title: "It reads the diff",
    text: "A new commit arrives. PatchGuard lists what the change could break, and starts with the riskiest part.",
    trace: <DiffLines diff={"-  if (payment.status === 'PAID') return;"} className="rounded-sm border text-[0.8rem] leading-6" />,
  },
  {
    title: "It follows the thread",
    text: "It parses the code around the change: who calls this function, what the function calls, and which tests cover it.",
    trace: (
      <ul className="grid gap-2 font-mono text-[0.8rem]">
        <li>processPayment()</li>
        <li className="border-l-2 border-dashed border-stitch pl-4">calls charge()</li>
        <li className="border-l-2 border-dashed border-stitch pl-4">covered by payment.service.test.js</li>
      </ul>
    ),
  },
  {
    title: "It makes a claim, with proof",
    text: "Every finding has to quote code that exists, at lines that exist. If the quote is not in your repository, the finding is dropped.",
    trace: (
      <blockquote className="border-l-4 border-stitch pl-4">
        <p className="font-bold">A payment can be charged twice</p>
        <p className="mt-1.5 font-mono text-[0.8rem]">await charge(payment.amount);</p>
      </blockquote>
    ),
  },
  {
    title: "A second agent argues against it",
    text: "The critic tries to disprove each claim. Matters of style, guesses and problems that were there before do not survive.",
    trace: (
      <ul className="grid gap-3 text-sm">
        <Verdict kept>The status is never read before charge()</Verdict>
        <Verdict>The variable name is unclear. Only a matter of style</Verdict>
      </ul>
    ),
  },
  {
    title: "Your own tests weigh in",
    text: "With a sandbox connected, the tests of your project run on the commit before the change and on the one after it.",
    trace: (
      <dl className="grid gap-3 text-sm">
        <TestRun label="Before this pull request" passed />
        <TestRun label="With this pull request" />
      </dl>
    ),
  },
  {
    title: "Then it waits for you",
    text: "You can edit the finding, leave it out, ask for a fix, or send it back with a question. Only your approval puts it on GitHub, as one review with comments at the right lines.",
    trace: (
      <p className="sewn rounded-md bg-primary px-6 py-6 font-display text-xl leading-snug text-primary-foreground [--stitch-color:var(--primary-foreground)]">
        This review waits for your decision
      </p>
    ),
  },
];

export function FollowedFinding() {
  return (
    <section id="how" className="light bg-background text-foreground">
      <div className="mx-auto max-w-[76rem] px-5 py-24 md:px-10 md:py-32">
        <h2 className="max-w-3xl font-display text-[clamp(2rem,4.4vw,3.75rem)] leading-[1.06] text-balance">
          One finding, followed from the commit to you
        </h2>
        <p className="mt-5 max-w-prose text-lg leading-8 text-muted-foreground">
          An example: someone tidies up a payment service and removes a line that looked unnecessary.
        </p>
        <ol className="relative mt-16 grid gap-16 md:gap-20">
          <li
            aria-hidden
            role="presentation"
            className="lp-thread absolute inset-y-2 left-[9px] w-[3px] bg-[repeating-linear-gradient(180deg,var(--stitch)_0_13px,transparent_13px_21px)] md:left-1/2 md:-ml-px"
          />
          {STEPS.map(({ title, text, trace }) => (
            <li key={title} className="relative grid gap-6 pl-12 md:grid-cols-2 md:gap-28 md:pl-0">
              <span
                aria-hidden
                className="absolute top-1.5 left-0 size-[21px] rotate-45 rounded-[3px] border-[3px] border-stitch bg-background md:left-1/2 md:-ml-[10px]"
              />
              <div className="lp-reveal">
                <h3 className="text-2xl leading-tight font-extrabold text-balance">{title}</h3>
                <p className="mt-3 max-w-prose leading-7 text-muted-foreground">{text}</p>
              </div>
              <div className="lp-reveal min-w-0 self-start rounded-lg border bg-card p-6">{trace}</div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Verdict({ kept = false, children }: { kept?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-4">
      <span className={kept ? undefined : "text-muted-foreground line-through"}>{children}</span>
      <Badge variant={kept ? "success" : "neutral"}>{kept ? "Accepted" : "Rejected"}</Badge>
    </li>
  );
}

function TestRun({ label, passed = false }: { label: string; passed?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt>{label}</dt>
      <dd>
        <Badge variant={passed ? "success" : "destructive"}>
          {passed ? <CheckIcon aria-hidden /> : <XIcon aria-hidden />}
          {passed ? "Passed" : "Failed"}
        </Badge>
      </dd>
    </div>
  );
}

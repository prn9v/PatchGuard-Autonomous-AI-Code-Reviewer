const NEVER = [
  "Post without your approval",
  "Approve, block or merge",
  "Change your code",
  "Give your tests a network",
  "Post one review twice",
];

export function Limits() {
  return (
    <section id="limits" className="dark bg-background text-foreground">
      <div className="mx-auto grid max-w-[88rem] gap-x-16 gap-y-12 px-5 py-24 md:px-10 md:py-32 lg:grid-cols-[1fr_1.9fr]">
        <div>
          <h2 className="text-2xl leading-tight font-extrabold text-balance">What PatchGuard never does</h2>
          <p className="mt-4 max-w-sm leading-7 text-muted-foreground">
            It reads code that strangers can write, so it holds as little power as possible. Tests run in containers
            without a network, without secrets and without root, and each container is thrown away afterwards.
          </p>
        </div>
        <ul className="grid gap-6 font-display lg:gap-8 text-[clamp(1.45rem,3.4vw,3.1rem)] leading-[1.15]">
          {NEVER.map((item) => (
            <li key={item}>
              <span className="lp-struck">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

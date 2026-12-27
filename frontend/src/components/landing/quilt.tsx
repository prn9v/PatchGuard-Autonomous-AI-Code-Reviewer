import { Sashiko, type SashikoMotif } from "@/components/cloth/sashiko";
import { cn } from "@/lib/utils";

interface Piece {
  title: string;
  text: string;
  motif: SashikoMotif;
  scale?: number;
  className: string;
}

/** How often each piece was dipped into the dye. */
const DYE = {
  pale: "bg-[oklch(0.86_0.045_240)] text-[oklch(0.25_0.062_257)]",
  light: "bg-[oklch(0.5_0.105_250)] text-white",
  middle: "bg-[oklch(0.385_0.098_254)] text-white",
  deep: "bg-[oklch(0.27_0.078_257)] text-white",
  persimmon: "bg-primary text-primary-foreground",
};

const PIECES: Piece[] = [
  { title: "Missing authorization", text: "A route that every signed-in user can call.", motif: "shippo", scale: 1.5, className: cn(DYE.deep, "md:col-span-7 md:row-span-2") },
  { title: "Payment state", text: "An order that can be paid twice.", motif: "seigaiha", scale: 1.3, className: cn(DYE.persimmon, "md:col-span-5") },
  { title: "Race conditions", text: "Two requests that arrive together.", motif: "yabane", className: cn(DYE.light, "md:col-span-3") },
  { title: "Error handling", text: "A failure nobody hears about.", motif: "juji", className: cn(DYE.pale, "md:col-span-2") },
  { title: "SQL injection", text: "A value pasted into a query.", motif: "masu", className: cn(DYE.pale, "md:col-span-3") },
  { title: "API contracts", text: "A field that clients still expect.", motif: "hishi", scale: 1.2, className: cn(DYE.middle, "md:col-span-4") },
  { title: "Database consistency", text: "Half of a write that stays behind.", motif: "amime", className: cn(DYE.deep, "md:col-span-5 md:row-span-2") },
  { title: "Regressions", text: "Something that worked before this change.", motif: "asanoha", scale: 1.1, className: cn(DYE.light, "md:col-span-7") },
];

export function Quilt() {
  return (
    <section id="finds" className="light bg-secondary text-foreground">
      <div className="mx-auto max-w-[88rem] px-5 py-24 md:px-10 md:py-32">
        <div className="grid items-end gap-x-16 gap-y-5 lg:grid-cols-[1.4fr_1fr]">
          <h2 className="font-display text-[clamp(2rem,4.4vw,3.75rem)] leading-[1.06] text-balance">
            It looks where people stop reading
          </h2>
          <p className="max-w-prose text-lg leading-8 text-muted-foreground">
            Expensive bugs sit in the caller of a changed function, or in a check that quietly disappeared. PatchGuard
            reads TypeScript, JavaScript, Python and Java.
          </p>
        </div>
        <ul className="mt-14 grid auto-rows-[11.5rem] grid-cols-2 gap-1.5 md:auto-rows-[13rem] md:grid-cols-12">
          {PIECES.map(({ title, text, motif, scale, className }) => (
            <li key={title} className={cn("group relative flex flex-col justify-end overflow-hidden rounded-[3px] p-4 md:p-5", className)}>
              <Sashiko
                motif={motif}
                scale={scale}
                className="absolute inset-0 size-full opacity-60 mask-b-from-10% mask-b-to-48% md:mask-b-from-20% md:mask-b-to-62% transition-opacity duration-500 group-hover:opacity-100"
              />
              <h3 className="relative text-lg leading-tight font-extrabold text-balance md:text-xl">{title}</h3>
              <p className="relative mt-1 text-sm leading-6 text-pretty">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

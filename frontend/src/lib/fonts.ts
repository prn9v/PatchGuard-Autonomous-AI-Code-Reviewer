import localFont from "next/font/local";

const display = localFont({
  src: "../../node_modules/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2",
  weight: "400",
  variable: "--font-dela",
  adjustFontFallback: false,
});

const sans = localFont({
  src: "../../node_modules/@fontsource-variable/m-plus-2/files/m-plus-2-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-mplus",
  adjustFontFallback: false,
});

const mono = localFont({
  src: "../../node_modules/@fontsource-variable/m-plus-1-code/files/m-plus-1-code-latin-wght-normal.woff2",
  weight: "100 700",
  variable: "--font-mplus-code",
  adjustFontFallback: false,
});

export const fontVariables = `${display.variable} ${sans.variable} ${mono.variable}`;

/** A small stand-in for the Next.js router that keeps the URL in memory. */
const listeners = new Set<() => void>();

export const navigation = {
  url: new URL("http://localhost:3000/"),
  go(href: string) {
    navigation.url = new URL(href, "http://localhost:3000");
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  router: {
    push: (href: string) => navigation.go(href),
    replace: (href: string) => navigation.go(href),
  },
};

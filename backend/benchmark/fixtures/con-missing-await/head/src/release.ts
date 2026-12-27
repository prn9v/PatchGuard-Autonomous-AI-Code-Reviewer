export interface Registry {
  publish(name: string): Promise<void>;
  announce(text: string): Promise<void>;
}

/** Publishes every package, then tells people about it. */
export async function release(registry: Registry, packages: string[]): Promise<void> {
  packages.forEach(async (name) => {
    await registry.publish(name);
  });
  await registry.announce(`Released ${packages.join(', ')}`);
}

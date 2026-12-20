/** Minimal typed pub/sub used between the simulation and the presentation layers. */
export class EventBus<E extends Record<string, unknown>> {
  private handlers: { [K in keyof E]?: Array<(payload: E[K]) => void> } = {};

  on<K extends keyof E>(key: K, fn: (payload: E[K]) => void): () => void {
    const list = (this.handlers[key] ??= []);
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit<K extends keyof E>(key: K, payload: E[K]): void {
    const list = this.handlers[key];
    if (list) for (const fn of [...list]) fn(payload);
  }
}

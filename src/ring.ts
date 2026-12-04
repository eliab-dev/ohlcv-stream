/** A fixed-capacity buffer that drops its oldest item when full. */
export class Ring<T> {
  readonly #items: (T | undefined)[];
  #head = 0;
  #size = 0;

  constructor(capacity: number) {
    this.#items = new Array<T | undefined>(capacity);
  }

  get size(): number {
    return this.#size;
  }

  push(item: T): void {
    const capacity = this.#items.length;
    this.#items[(this.#head + this.#size) % capacity] = item;
    if (this.#size < capacity) this.#size++;
    else this.#head = (this.#head + 1) % capacity;
  }

  /** Items from oldest to newest. */
  toArray(): T[] {
    const out = new Array<T>(this.#size);
    for (let i = 0; i < this.#size; i++) out[i] = this.#items[(this.#head + i) % this.#items.length] as T;
    return out;
  }
}

/**
 * Observable Pattern
 * 
 * A lightweight reactive programming pattern for event streams.
 * Similar to RxJS but minimal and focused on AlephNet's needs.
 */

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Observer interface
 */
export interface Observer<T> {
  next: (value: T) => void;
  error?: (err: Error) => void;
  complete?: () => void;
}

/**
 * Subscription interface for cleanup
 */
export interface Subscription {
  unsubscribe(): void;
  readonly closed: boolean;
}

/**
 * Observable producer function
 */
export type Producer<T> = (observer: Observer<T>) => (() => void) | void;

// ═══════════════════════════════════════════════════════════════════════════
// OBSERVABLE CLASS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Observable implementation
 */
export class Observable<T> {
  constructor(private producer: Producer<T>) {}
  
  /**
   * Subscribe to the observable
   */
  subscribe(observer: Observer<T> | ((value: T) => void)): Subscription {
    const normalizedObserver: Observer<T> = 
      typeof observer === 'function' 
        ? { next: observer }
        : observer;
    
    let closed = false;
    let cleanedUp = false;
    const cleanup = this.producer({
      next: (value) => {
        if (!closed) normalizedObserver.next(value);
      },
      error: (err) => {
        if (!closed) {
          closed = true;
          normalizedObserver.error?.(err);
        }
      },
      complete: () => {
        if (!closed) {
          closed = true;
          normalizedObserver.complete?.();
        }
      }
    });
    // A synchronous source can complete/error inside the producer before
    // this subscription exists; the returned teardown must still run, so
    // cleanup is tracked separately from the closed flag.
    const runCleanup = (): void => {
      if (cleanedUp) return;
      cleanedUp = true;
      cleanup?.();
    };
    
    return {
      unsubscribe: () => {
        closed = true;
        runCleanup();
      },
      get closed() { return closed; }
    };
  }
  
  // ═══════════════════════════════════════════════════════════════════════
  // OPERATORS
  // ═══════════════════════════════════════════════════════════════════════
  
  /**
   * Transform values
   */
  map<U>(fn: (value: T) => U): Observable<U> {
    return new Observable<U>((observer) => {
      const sub = this.subscribe({
        next: (value) => observer.next(fn(value)),
        error: observer.error,
        complete: observer.complete
      });
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Filter values
   */
  filter(predicate: (value: T) => boolean): Observable<T> {
    return new Observable<T>((observer) => {
      const sub = this.subscribe({
        next: (value) => {
          if (predicate(value)) observer.next(value);
        },
        error: observer.error,
        complete: observer.complete
      });
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Take first n values
   */
  take(count: number): Observable<T> {
    return new Observable<T>((observer) => {
      if (count <= 0) {
        // Nothing to take: complete immediately, never subscribe.
        observer.complete?.();
        return () => undefined;
      }
      let remaining = count;
      let completed = false;
      // `sub` is assigned after subscribe() returns, but a synchronous source
      // (of/from) can call next() during subscribe — the completion and
      // unsubscribe below therefore must not dereference it before then.
      let sub: Subscription | null = null;
      sub = this.subscribe({
        next: (value) => {
          if (completed || remaining <= 0) return;
          remaining--;
          observer.next(value);
          if (remaining === 0) {
            completed = true;
            observer.complete?.();
            sub?.unsubscribe();
          }
        },
        error: observer.error,
        complete: observer.complete
      });
      if (completed) sub.unsubscribe();
      return () => sub?.unsubscribe();
    });
  }
  
  /**
   * Skip first n values
   */
  skip(count: number): Observable<T> {
    return new Observable<T>((observer) => {
      let skipped = 0;
      const sub = this.subscribe({
        next: (value) => {
          if (skipped >= count) {
            observer.next(value);
          } else {
            skipped++;
          }
        },
        error: observer.error,
        complete: observer.complete
      });
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Debounce values
   */
  debounce(ms: number): Observable<T> {
    return new Observable<T>((observer) => {
      let timeout: ReturnType<typeof setTimeout> | null = null;
      let pending: T | undefined;
      let hasPending = false;

      const flush = (): void => {
        if (!hasPending) return;
        hasPending = false;
        observer.next(pending as T);
      };

      const sub = this.subscribe({
        next: (value) => {
          pending = value;
          hasPending = true;
          if (timeout) clearTimeout(timeout);
          timeout = setTimeout(() => {
            timeout = null;
            flush();
          }, ms);
        },
        error: (err) => {
          if (timeout) clearTimeout(timeout);
          timeout = null;
          hasPending = false;
          observer.error?.(err);
        },
        complete: () => {
          // The trailing value is the honest last reading: flush it before
          // completing rather than dropping it with the pending timer.
          if (timeout) clearTimeout(timeout);
          timeout = null;
          flush();
          observer.complete?.();
        }
      });

      return () => {
        if (timeout) clearTimeout(timeout);
        timeout = null;
        hasPending = false;
        sub.unsubscribe();
      };
    });
  }
  
  /**
   * Throttle values
   */
  throttle(ms: number): Observable<T> {
    return new Observable<T>((observer) => {
      let lastTime = 0;
      
      const sub = this.subscribe({
        next: (value) => {
          const now = Date.now();
          if (now - lastTime >= ms) {
            lastTime = now;
            observer.next(value);
          }
        },
        error: observer.error,
        complete: observer.complete
      });
      
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Merge with another observable
   */
  merge(other: Observable<T>): Observable<T> {
    return new Observable<T>((observer) => {
      const subs: Subscription[] = [];
      let terminated = false;
      const teardown = (): void => {
        for (const sub of subs) sub.unsubscribe();
      };
      let completed1 = false;
      let completed2 = false;
      const checkComplete = (): void => {
        if (!completed1 || !completed2 || terminated) return;
        terminated = true;
        observer.complete?.();
        teardown();
      };
      const fail = (err: Error): void => {
        if (terminated) return;
        terminated = true;
        observer.error?.(err);
        teardown();
      };

      const sub1 = this.subscribe({
        next: (value) => { if (!terminated) observer.next(value); },
        error: fail,
        complete: () => { completed1 = true; checkComplete(); }
      });
      subs.push(sub1);
      // A synchronous error tears down what exists and stops subscribing.
      if (!terminated) {
        const sub2 = other.subscribe({
          next: (value) => { if (!terminated) observer.next(value); },
          error: fail,
          complete: () => { completed2 = true; checkComplete(); }
        });
        subs.push(sub2);
      }
      if (terminated) teardown();
      return teardown;
    });
  }
  
  /**
   * Scan (reduce over time)
   */
  scan<U>(fn: (acc: U, value: T) => U, initial: U): Observable<U> {
    return new Observable<U>((observer) => {
      let acc = initial;
      
      const sub = this.subscribe({
        next: (value) => {
          acc = fn(acc, value);
          observer.next(acc);
        },
        error: observer.error,
        complete: observer.complete
      });
      
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Distinct until changed
   */
  distinctUntilChanged(compare?: (a: T, b: T) => boolean): Observable<T> {
    return new Observable<T>((observer) => {
      let lastValue: T | undefined;
      let hasValue = false;
      const eq = compare || ((a, b) => a === b);
      
      const sub = this.subscribe({
        next: (value) => {
          if (!hasValue || !eq(lastValue!, value)) {
            hasValue = true;
            lastValue = value;
            observer.next(value);
          }
        },
        error: observer.error,
        complete: observer.complete
      });
      
      return () => sub.unsubscribe();
    });
  }
  
  /**
   * Convert to promise (first value)
   */
  toPromise(): Promise<T> {
    return new Promise((resolve, reject) => {
      const sub = this.take(1).subscribe({
        next: (value) => {
          resolve(value);
        },
        error: reject,
        complete: () => reject(new Error('Observable completed without emitting'))
      });
    });
  }
  
  // ═══════════════════════════════════════════════════════════════════════
  // STATIC FACTORIES
  // ═══════════════════════════════════════════════════════════════════════
  
  /**
   * Create from a single value
   */
  static of<T>(...values: T[]): Observable<T> {
    return new Observable<T>((observer) => {
      for (const value of values) {
        observer.next(value);
      }
      observer.complete?.();
    });
  }
  
  /**
   * Create from an array
   */
  static from<T>(iterable: Iterable<T>): Observable<T> {
    return new Observable<T>((observer) => {
      for (const value of iterable) {
        observer.next(value);
      }
      observer.complete?.();
    });
  }
  
  /**
   * Create from a promise
   */
  static fromPromise<T>(promise: Promise<T>): Observable<T> {
    return new Observable<T>((observer) => {
      promise
        .then((value) => {
          observer.next(value);
          observer.complete?.();
        })
        .catch((err) => observer.error?.(err));
    });
  }
  
  /**
   * Create an interval observable
   */
  static interval(ms: number): Observable<number> {
    return new Observable<number>((observer) => {
      let count = 0;
      const id = setInterval(() => {
        observer.next(count++);
      }, ms);
      return () => clearInterval(id);
    });
  }
  
  /**
   * Create a timer observable
   */
  static timer(ms: number): Observable<void> {
    return new Observable<void>((observer) => {
      const id = setTimeout(() => {
        observer.next();
        observer.complete?.();
      }, ms);
      return () => clearTimeout(id);
    });
  }
  
  /**
   * Create empty observable that completes immediately
   */
  static empty<T>(): Observable<T> {
    return new Observable<T>((observer) => {
      observer.complete?.();
    });
  }
  
  /**
   * Merge multiple observables
   */
  static merge<T>(...observables: Observable<T>[]): Observable<T> {
    return new Observable<T>((observer) => {
      const subscriptions: Subscription[] = [];
      let completedCount = 0;
      let terminated = false;
      const teardown = (): void => {
        subscriptions.forEach(s => s.unsubscribe());
      };
      const fail = (err: Error): void => {
        if (terminated) return;
        terminated = true;
        observer.error?.(err);
        teardown();
      };

      for (const obs of observables) {
        if (terminated) break;
        const sub = obs.subscribe({
          next: (value) => { if (!terminated) observer.next(value); },
          error: fail,
          complete: () => {
            completedCount++;
            if (completedCount === observables.length && !terminated) {
              terminated = true;
              observer.complete?.();
              teardown();
            }
          }
        });
        subscriptions.push(sub);
      }

      if (terminated) teardown();
      return teardown;
    });
  }
  
  /**
   * Combine latest values from multiple observables
   */
  static combineLatest<T extends unknown[]>(
    ...observables: { [K in keyof T]: Observable<T[K]> }
  ): Observable<T> {
    return new Observable<T>((observer) => {
      const values: unknown[] = new Array(observables.length);
      const hasValue: boolean[] = new Array(observables.length).fill(false);
      const subscriptions: Subscription[] = [];
      let completedCount = 0;
      let terminated = false;
      const teardown = (): void => {
        subscriptions.forEach(s => s.unsubscribe());
      };
      const fail = (err: Error): void => {
        if (terminated) return;
        terminated = true;
        observer.error?.(err);
        teardown();
      };

      observables.forEach((obs, index) => {
        if (terminated) return;
        const sub = obs.subscribe({
          next: (value) => {
            if (terminated) return;
            values[index] = value;
            hasValue[index] = true;
            if (hasValue.every(Boolean)) {
              observer.next([...values] as T);
            }
          },
          error: fail,
          complete: () => {
            completedCount++;
            if (completedCount === observables.length && !terminated) {
              terminated = true;
              observer.complete?.();
              teardown();
            }
          }
        });
        subscriptions.push(sub);
      });

      if (terminated) teardown();
      return teardown;
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SUBJECT (Observable + Observer)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Subject - an Observable that can be manually controlled
 */
export class Subject<T> extends Observable<T> {
  private observers: Set<Observer<T>> = new Set();
  private _closed = false;
  
  constructor() {
    super((observer) => {
      this.observers.add(observer);
      return () => this.observers.delete(observer);
    });
  }
  
  next(value: T): void {
    if (this._closed) return;
    for (const observer of this.observers) {
      observer.next(value);
    }
  }
  
  error(err: Error): void {
    if (this._closed) return;
    this._closed = true;
    for (const observer of this.observers) {
      observer.error?.(err);
    }
    this.observers.clear();
  }
  
  complete(): void {
    if (this._closed) return;
    this._closed = true;
    for (const observer of this.observers) {
      observer.complete?.();
    }
    this.observers.clear();
  }
  
  get closed(): boolean {
    return this._closed;
  }
  
  asObservable(): Observable<T> {
    return new Observable((observer) => {
      return this.subscribe(observer).unsubscribe;
    });
  }
}

/**
 * BehaviorSubject - Subject with current value
 */
export class BehaviorSubject<T> extends Subject<T> {
  constructor(private currentValue: T) {
    super();
  }
  
  get value(): T {
    return this.currentValue;
  }
  
  override next(value: T): void {
    this.currentValue = value;
    super.next(value);
  }
  
  override subscribe(observer: Observer<T> | ((value: T) => void)): Subscription {
    const sub = super.subscribe(observer);
    // Emit current value immediately — but never after the subject closed.
    if (this.closed) return sub;
    if (typeof observer === 'function') {
      observer(this.currentValue);
    } else {
      observer.next(this.currentValue);
    }
    return sub;
  }
}

/**
 * ReplaySubject - Subject that replays last N values to new subscribers
 */
export class ReplaySubject<T> extends Subject<T> {
  private buffer: T[] = [];
  
  constructor(private bufferSize: number = Infinity) {
    super();
  }
  
  override next(value: T): void {
    this.buffer.push(value);
    if (this.buffer.length > this.bufferSize) {
      this.buffer.shift();
    }
    super.next(value);
  }
  
  override subscribe(observer: Observer<T> | ((value: T) => void)): Subscription {
    // Replay buffered values
    const normalizedObserver: Observer<T> = 
      typeof observer === 'function' 
        ? { next: observer }
        : observer;
    
    for (const value of this.buffer) {
      normalizedObserver.next(value);
    }
    
    return super.subscribe(observer);
  }
}

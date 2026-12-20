import { describe, it, expect, afterEach, jest } from '@jest/globals';
import { Observable, Subject } from '../../src/common/patterns/Observable';

describe('Observable', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('take(1) works on a synchronous source without a TDZ crash', () => {
    const values: number[] = [];
    let completed = false;
    const sub = Observable.of(1, 2, 3)
      .take(1)
      .subscribe({
        next: (value) => values.push(value),
        complete: () => {
          completed = true;
        }
      });

    expect(values).toEqual([1]);
    expect(completed).toBe(true);
    expect(sub.closed).toBe(true);
  });

  it('take(n) stops a synchronous source after n values and completes once', () => {
    const values: number[] = [];
    let completes = 0;
    Observable.from([1, 2, 3, 4])
      .take(2)
      .subscribe({
        next: (value) => values.push(value),
        complete: () => {
          completes += 1;
        }
      });

    expect(values).toEqual([1, 2]);
    expect(completes).toBe(1);
  });

  it('take(0) completes immediately without subscribing', () => {
    let subscribed = false;
    const source = new Observable<number>(() => {
      subscribed = true;
    });
    let completed = false;
    source.take(0).subscribe({ next: () => undefined, complete: () => (completed = true) });

    expect(subscribed).toBe(false);
    expect(completed).toBe(true);
  });

  it('debounce flushes the trailing value on complete', () => {
    jest.useFakeTimers();
    const values: number[] = [];
    let completed = false;

    Observable.of(1, 2, 3)
      .debounce(50)
      .subscribe({
        next: (value) => values.push(value),
        complete: () => {
          completed = true;
        }
      });

    expect(values).toEqual([3]);
    expect(completed).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('debounce emits the last value after the quiet period', () => {
    jest.useFakeTimers();
    const values: number[] = [];
    const subject = new Subject<number>();

    subject.debounce(50).subscribe((value) => values.push(value));
    subject.next(1);
    subject.next(2);
    jest.advanceTimersByTime(50);

    expect(values).toEqual([2]);
  });

  it('merge tears down the sibling subscription when one source errors', () => {
    let cleanupCalls = 0;
    const failing = new Observable<number>((observer) => {
      observer.error?.(new Error('boom'));
      return () => {
        cleanupCalls += 1;
      };
    });
    const live = new Observable<number>(() => () => {
      cleanupCalls += 1;
    });
    const errors: Error[] = [];

    failing.merge(live).subscribe({
      next: () => undefined,
      error: (err) => errors.push(err)
    });

    expect(errors).toHaveLength(1);
    expect(cleanupCalls).toBe(1);
  });

  it('Subject only delivers to unsubscribed observers and closes for good', () => {
    const subject = new Subject<number>();
    const seen: number[] = [];
    const first = subject.subscribe((value) => seen.push(value));
    subject.next(1);
    first.unsubscribe();
    subject.next(2);
    subject.complete();
    subject.next(3);

    expect(seen).toEqual([1]);
    expect(subject.closed).toBe(true);
  });
});

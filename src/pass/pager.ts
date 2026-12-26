import { alertWindow } from './dispatch';

export type PageResult = 'accepted' | 'failed' | 'unknown';
export interface Pager {
  callGroup(id: string): Promise<PageResult>;
}

export class FakePager implements Pager {
  readonly attempts: string[] = [];
  constructor(public result: PageResult = 'accepted') {}
  async callGroup(id: string) {
    this.attempts.push(id);
    return this.result;
  }
}

// One physical alert can serve multiple distinct food sends. Only user gestures call this.
export class GroupAlert {
  until = 0;
  private pending?: Promise<PageResult>;
  constructor(
    private pager: Pager,
    private clock = Date.now
  ) {}
  request(id: string, repeat: boolean): Promise<PageResult> {
    if (this.pending || this.clock() < this.until) {
      if (repeat) {
        return Promise.resolve('failed');
      }
      return this.pending ?? Promise.resolve('accepted');
    }
    this.pending = this.pager
      .callGroup(id)
      .catch((): PageResult => 'unknown')
      .then((result) => {
        this.pending = undefined;
        if (result === 'accepted') {
          this.until = this.clock() + alertWindow;
        }
        return result;
      });
    return this.pending;
  }
}

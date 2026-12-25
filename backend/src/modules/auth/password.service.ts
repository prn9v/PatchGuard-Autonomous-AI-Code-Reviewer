import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  /**
   * Without a stored hash this still does the same work, so that response time
   * does not reveal whether an email is registered.
   */
  async verify(hash: string | null | undefined, password: string): Promise<boolean> {
    this.dummyHash ??= this.hash('no-such-account');
    const matches = await argon2.verify(hash ?? (await this.dummyHash), password);
    return Boolean(hash) && matches;
  }
}

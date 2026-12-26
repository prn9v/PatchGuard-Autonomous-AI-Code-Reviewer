/** A small repository with a pull request that breaks the payment service in two ways. */

export const SERVICE = 'src/payments/payment.service.ts';
export const CONTROLLER = 'src/payments/payment.controller.ts';
export const GATEWAY = 'src/payments/gateway.ts';
export const GUARD = 'src/auth/jwt.guard.ts';
export const DB = 'src/db.ts';
export const TEST = 'test/payments/payment.service.spec.ts';

export const FILES: Record<string, string> = {
  [SERVICE]: `import { Db } from '../db';
import { charge } from './gateway';

export class PaymentService {
  constructor(private readonly db: Db) {}

  async processPayment(id: string) {
    const payment = await this.db.find(id);
    await charge(payment.amount);
    await this.db.query(\`UPDATE payments SET status = 'PAID' WHERE id = '\${id}'\`);
    return payment;
  }

  describe() {
    return 'payments';
  }
}
`,
  [CONTROLLER]: `import { JwtGuard } from '../auth/jwt.guard';
import { PaymentService } from './payment.service';

@Controller('payments')
@UseGuards(JwtGuard)
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Post(':id/process')
  process(@Param('id') id: string) {
    return this.payments.processPayment(id);
  }
}
`,
  [GATEWAY]: `export async function charge(amount: number) {
  return post('/charges', { amount });
}

async function post(path: string, body: object) {
  return fetch(path, { method: 'POST', body: JSON.stringify(body) });
}
`,
  [GUARD]: `export class JwtGuard {
  canActivate(context: Context) {
    return Boolean(context.user);
  }
}
`,
  [DB]: `export class Db {
  async find(id: string) {
    return this.query('SELECT * FROM payments WHERE id = $1', [id]);
  }
  async query(sql: string, values: unknown[] = []) {
    return pool.query(sql, values);
  }
}
`,
  [TEST]: `it('charges once', () => {
  service.processPayment('1');
});
`,
  'README.md': '# Payments\n',
  '.env': 'SECRET=1\n',
};

export const SERVICE_PATCH = `@@ -6,9 +6,8 @@ export class PaymentService {
 
   async processPayment(id: string) {
     const payment = await this.db.find(id);
-    if (payment.status !== 'PENDING') throw new Error('Already processed');
     await charge(payment.amount);
-    await this.db.query('UPDATE payments SET status = $1 WHERE id = $2', ['PAID', id]);
+    await this.db.query(\`UPDATE payments SET status = 'PAID' WHERE id = '\${id}'\`);
     return payment;
   }
 `;

export const CHANGED_FILES = [
  { filename: SERVICE, status: 'modified', additions: 1, deletions: 2, changes: 3, patch: SERVICE_PATCH },
  { filename: 'README.md', status: 'modified', additions: 1, deletions: 0, changes: 1, patch: '@@ -0,0 +1 @@\n+# Payments' },
];

/** The stored form of the changed files. */
export const STORED_FILES = CHANGED_FILES.map(({ changes: _changes, ...file }) => ({ ...file, previousFilename: null }));

export const PLAN = {
  tasks: [
    {
      filePath: SERVICE,
      symbol: 'PaymentService.processPayment',
      riskCategory: 'PAYMENTS',
      hypothesis: 'The payment may be charged twice, because the status is not checked any more',
      priority: 'HIGH',
      reason: 'The status check was removed',
    },
  ],
};

/** One finding as Gemini returns it. */
export const doubleCharge = (overrides: object = {}) => ({
  title: 'A payment can be charged twice',
  category: 'PAYMENT_STATE_TRANSITION',
  severity: 'HIGH',
  assessment: 'CONFIRMED',
  filePath: SERVICE,
  lineNumber: 8,
  endLine: 9,
  description: 'processPayment charges without checking the status, so a second call for a paid payment charges again.',
  evidence: [
    { filePath: SERVICE, startLine: 9, endLine: 9, quote: 'await charge(payment.amount);', source: 'HEAD' },
    { filePath: SERVICE, startLine: 9, endLine: 9, quote: "if (payment.status !== 'PENDING') throw new Error('Already processed');", source: 'REMOVED' },
  ],
  impact: 'Customers pay twice for one order.',
  suggestedFix: 'Restore the status check before charge().',
  confidence: 0.9,
  relatedSymbols: ['charge'],
  ...overrides,
});

export const sqlInjection = (overrides: object = {}) =>
  doubleCharge({
    title: 'SQL injection through the payment id',
    category: 'SQL_INJECTION',
    severity: 'CRITICAL',
    lineNumber: 10,
    endLine: 10,
    description: 'The id from the request is put into the SQL text, so a crafted id can change the statement.',
    evidence: [
      { filePath: SERVICE, startLine: 10, endLine: 10, quote: "UPDATE payments SET status = 'PAID' WHERE id = '${id}'", source: 'HEAD' },
    ],
    impact: 'An attacker can change any payment.',
    suggestedFix: 'Pass the id as a bound parameter.',
    relatedSymbols: [],
    ...overrides,
  });

/** A correct fix for the double charge, as Gemini returns it. */
export const FIX = {
  fixable: true,
  edits: [
    {
      startLine: 9,
      endLine: 9,
      original: '    await charge(payment.amount);',
      replacement: "    if (payment.status !== 'PENDING') throw new Error('Already processed');\n    await charge(payment.amount);",
    },
  ],
  explanation: 'Checks the status again before the charge.',
};

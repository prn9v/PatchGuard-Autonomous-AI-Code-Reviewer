import { findSymbol, parseCode, symbolAt } from './code-parser';

describe('parseCode', () => {
  it('reads TypeScript: symbols, imports, calls and NestJS routes with their guards', () => {
    const outline = parseCode(
      `import { Db, Clock as Time } from './db.js';
import type { User } from '@/user';
@Controller('payments')
@UseGuards(JwtGuard)
export class PaymentsController {
  constructor(private readonly db: Db) {}
  @Post(':id/refund')
  @Roles('ADMIN')
  async refund(id: string) {
    return this.db.save(new Refund(id));
  }
  private later = async () => { run(); };
}
export const pay = async (amount: number) => { charge(amount); };`,
      'typescript',
    );
    expect(outline.hasErrors).toBe(false);
    expect(outline.symbols.map(({ qualifiedName, kind }) => [qualifiedName, kind])).toEqual([
      ['PaymentsController', 'class'],
      ['PaymentsController.constructor', 'method'],
      ['PaymentsController.refund', 'method'],
      ['PaymentsController.later', 'method'],
      ['pay', 'function'],
    ]);
    // Decorators belong to the method, so that removing one counts as a change of it.
    expect(findSymbol(outline, 'refund')).toMatchObject({ startLine: 7, endLine: 11, decorators: ["@Post(':id/refund')", "@Roles('ADMIN')"] });
    expect(symbolAt(outline, 10)?.qualifiedName).toBe('PaymentsController.refund');
    expect(outline.imports).toEqual([
      { source: './db.js', names: ['Db', 'Time'], line: 1 },
      { source: '@/user', names: ['User'], line: 2 },
    ]);
    expect(outline.calls).toContainEqual({ name: 'save', expression: 'this.db.save', line: 10 });
    expect(outline.routes).toEqual([
      { method: 'POST', path: '/payments/:id/refund', line: 9, handler: 'PaymentsController.refund', middleware: ['JwtGuard', 'ADMIN'] },
    ]);
  });

  it('reads JavaScript: CommonJS, Express routes and middleware', () => {
    const outline = parseCode(
      `const { pay } = require('./pay');
exports.refund = async (req, res) => { pay(req.body); };
router.post('/refund', requireUser, limit(3), exports.refund);
client.get('/not-a-route');`,
      'javascript',
    );
    expect(outline.symbols.map(({ name }) => name)).toEqual(['refund']);
    expect(outline.imports).toEqual([{ source: './pay', names: ['pay'], line: 1 }]);
    expect(outline.routes).toEqual([
      { method: 'POST', path: '/refund', line: 3, handler: 'refund', middleware: ['requireUser', 'limit'] },
    ]);
  });

  it('reads JSX and Next.js route handlers', () => {
    const outline = parseCode('export async function POST() { return <b>{go()}</b>; }', 'tsx');
    expect(outline.hasErrors).toBe(false);
    expect(outline.routes).toMatchObject([{ method: 'POST', handler: 'POST' }]);
    expect(outline.calls).toMatchObject([{ name: 'go' }]);
  });

  it('reads Python: decorators, FastAPI dependencies and Django paths', () => {
    const outline = parseCode(
      `from .models import User as U, Order
import os.path
@router.post("/pay/{id}")
@audited
async def pay(id: int, user = Depends(get_user)):
    return Order.objects.get(id)
class Service(Base):
    def run(self):
        self.repo.save()
urlpatterns = [path("orders/", views.orders)]`,
      'python',
    );
    expect(outline.symbols.map(({ qualifiedName, startLine }) => [qualifiedName, startLine])).toEqual([
      ['pay', 3],
      ['Service', 7],
      ['Service.run', 8],
    ]);
    expect(outline.imports).toEqual([
      { source: '.models', names: ['U', 'Order'], line: 1 },
      { source: 'os.path', names: ['os'], line: 2 },
    ]);
    expect(outline.routes).toMatchObject([
      { method: 'POST', path: '/pay/{id}', handler: 'pay', middleware: ['audited', 'get_user'] },
      { method: 'ALL', path: '/orders', handler: 'orders' },
    ]);
  });

  it('reads Java: annotations, Spring routes and constructor calls', () => {
    const outline = parseCode(
      `import com.acme.Ledger;
@RestController
@RequestMapping("/api")
public class PayController {
  @PreAuthorize("hasRole('ADMIN')")
  @PostMapping("/pay/{id}")
  public void pay(String id) { ledger.add(new Entry(id)); }
}`,
      'java',
    );
    expect(outline.symbols.map(({ qualifiedName }) => qualifiedName)).toEqual(['PayController', 'PayController.pay']);
    expect(outline.imports).toEqual([{ source: 'com.acme.Ledger', names: ['Ledger'], line: 1 }]);
    expect(outline.calls.map(({ expression }) => expression)).toEqual(['ledger.add', 'new Entry']);
    expect(outline.routes).toMatchObject([{ method: 'POST', path: '/api/pay/{id}', middleware: ['PreAuthorize'] }]);
  });

  it.each([
    ['typescript', 'db.query(`SELECT * FROM t WHERE id = ${id}`);', 1],
    ['typescript', 'db.$queryRaw`SELECT * FROM t WHERE id = ${id}`;', 0],
    ['typescript', "db.query('SELECT * FROM t WHERE id = ' + id + ' LIMIT 1');", 1],
    ['typescript', "log('Select a file from the list ' + name);", 1],
    ['typescript', "db.query('SELECT * FROM t WHERE id = $1', [id]);", 0],
    ['python', 'db.execute(f"SELECT * FROM t WHERE id = {id}")', 1],
    ['python', 'db.execute("DELETE FROM t WHERE id = %s" % id)', 1],
    ['python', 'db.execute("DELETE FROM t WHERE id = %s", (id,))', 0],
    ['java', 'class A { void b() { db.query("SELECT * FROM t WHERE id = " + id); } }', 1],
  ] as const)('finds SQL that is built from values (%s: %s)', (language, code, expected) => {
    expect(parseCode(code, language).sqlInterpolations).toHaveLength(expected);
  });

  it.each([
    ['typescript', 'try { a(); } catch (e) {}', 1],
    ['typescript', 'try { a(); } catch (e) { log(e); }', 0],
    ['python', 'try:\n  a()\nexcept Exception:\n  pass', 1],
    ['java', 'class A { void b() { try { c(); } catch (Exception e) {} } }', 1],
  ] as const)('finds empty error handlers (%s: %s)', (language, code, expected) => {
    expect(parseCode(code, language).emptyHandlers).toHaveLength(expected);
  });

  it('survives broken code, very deep nesting and files above 32 KB', () => {
    expect(parseCode('function a( { ][', 'typescript').hasErrors).toBe(true);
    expect(() => parseCode(`${'['.repeat(5_000)}${']'.repeat(5_000)}`, 'javascript')).not.toThrow();
    const long = parseCode(`${'// é\n'.repeat(20_000)}function last() {}`, 'javascript');
    expect(long.symbols).toMatchObject([{ name: 'last', startLine: 20_001 }]);
  });
});

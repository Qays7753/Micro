/** أمر حدود الخطة المجانية (البندان 1 و7): إعلان سطح وسيط العدّ — يستورده
 * حارس عدد الاستعلامات في worker/tests ليعدّ ما يمرّ على سلك PostgreSQL. */
export interface CountingProxy {
  host: string;
  port: number;
  connectionString: string;
  totals(): { queries: number; rows: number; serverBytes: number };
  lastError(): string | null;
  reset(): void;
  close(): Promise<void>;
}
export function startCountingProxy(target: {
  host: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
}): Promise<CountingProxy>;

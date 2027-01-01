/**
 * أمر «حدود الخطة المجانية» (البند 1): وسيط عدّ على مستوى بروتوكول PostgreSQL.
 *
 * يجلس بين العامل (workerd عبر cloudflare:sockets) وقاعدة البيانات، ويعدّ ما
 * يمرّ فعلاً على السلك بلا أي تغيير في كود العامل:
 *  - «الاستعلامات» = رسائل Query (Q) + رسائل Bind (B) من العميل؛ كل تنفيذ
 *    لعبارة — بسيطة أو مُعامَلة (Parse/Bind/Execute) — رسالة واحدة منها.
 *  - «الصفوف» = رسائل DataRow (D) من الخادم، أي الصفوف التي وصلت العامل فعلًا.
 *  - «بايت الخادم» = مجموع ما أرسله الخادم.
 *
 * نفس آلية العدّ هي التي يستعملها حارس البند 7 (اختبار يعدّ الاستعلامات لا
 * الوقت)، فالرقم المسجَّل في الحارس هو الرقم نفسه الذي تراه أداة القياس.
 */
import net from "node:net";

/**
 * @param {{ host: string, port: number, database: string, user?: string, password?: string }} target
 *   عنوان PostgreSQL الحقيقي (والاسم وكلمة المرور يعودان في عنوان الوسيط كما هما)
 */
export async function startCountingProxy(target) {
  const userInfo =
    target.user === undefined
      ? "micro"
      : `${target.user}${target.password === undefined ? "" : `:${target.password}`}`;
  const server = net.createServer(client => {
    const upstream = net.connect(target.port, target.host);
    /** @type {{ queries: number, rows: number, serverBytes: number, closed: boolean }} */
    const counters = { queries: 0, rows: 0, serverBytes: 0, closed: false };
    proxyState.connections += 1;
    proxyState.perConnection.push(counters);
    const close = () => {
      counters.closed = true;
    };
    client.on("close", close);
    upstream.on("close", close);
    let frontendStarted = false;
    let startupPending = null;

    client.on("data", chunk => {
      // قبل البدء: SSLRequest/GSSENCRequest (8 بايت بلا نوع) يُرَدّ عليها «N»،
      // ثم رسالة البدء (طولها في أول 4 بايت بلا نوع) تُستهلك كاملة، وبعدها
      // تبدأ إطارات النوع+الطول المعتادة.
      if (!frontendStarted) {
        let rest = Buffer.concat([startupPending ?? Buffer.alloc(0), chunk]);
        startupPending = null;
        if (rest.length >= 8 && rest.readInt32BE(0) === 8) {
          const code = rest.readInt32BE(4);
          if (code === 80877103 || code === 80877104) {
            client.write(Buffer.from([0x4e])); // 'N'
            rest = rest.subarray(8);
            if (rest.length === 0) return;
          }
        }
        if (rest.length < 4 || rest.length < rest.readInt32BE(0)) {
          startupPending = rest; // رسالة البدء لم تكتمل بعد
          return;
        }
        const startupLength = rest.readInt32BE(0);
        upstream.write(rest.subarray(0, startupLength));
        frontendStarted = true;
        rest = rest.subarray(startupLength);
        if (rest.length > 0) handleFrontend(rest);
        return;
      }
      handleFrontend(chunk);
    });
    client.on("end", () => upstream.end());
    client.on("error", () => upstream.destroy());
    upstream.on("data", handleBackend);
    upstream.on("end", () => client.end());
    upstream.on("error", () => client.destroy());

    let frontBuffer = Buffer.alloc(0);
    function handleFrontend(chunk) {
      frontBuffer = Buffer.concat([frontBuffer, chunk]);
      let offset = 0;
      while (offset + 5 <= frontBuffer.length) {
        const type = frontBuffer[offset];
        const length = frontBuffer.readInt32BE(offset + 1);
        if (length < 4 || offset + 1 + length > frontBuffer.length) break;
        if (type === 0x51 /* Q */ || type === 0x42 /* B */) counters.queries += 1;
        if (process.env.MICRO_PROXY_DEBUG === "1" && type === 0x42)
          console.error(
            "[proxy] Bind:",
            JSON.stringify(
              frontBuffer
                .subarray(offset + 1, offset + 1 + length)
                .toString("utf8")
                .replace(/\0/g, "␀"),
            ),
          );
        offset += 1 + length;
      }
      if (offset > 0) frontBuffer = frontBuffer.subarray(offset);
      upstream.write(chunk);
    }

    let backBuffer = Buffer.alloc(0);
    let lastParse = "";
    function handleBackend(chunk) {
      if (process.env.MICRO_PROXY_DEBUG === "1") {
        for (let i = 0; i + 5 <= chunk.length;) {
          const t = chunk.subarray(i, i + 1).toString("latin1");
          if (t === "P")
            lastParse =
              chunk
                .subarray(i + 5, i + 1 + chunk.readInt32BE(i + 1))
                .toString("utf8")
                .split("\0")[1] ?? "";
          if (t === "E")
            console.error(
              "[proxy] E frame:",
              chunk
                .subarray(i + 5, i + 1 + chunk.readInt32BE(i + 1))
                .toString("utf8")
                .replace(/\0/g, " | "),
            );
          if (i + 1 + chunk.readInt32BE(i + 1) > chunk.length) break;
          i += 1 + chunk.readInt32BE(i + 1);
        }
      }
      counters.serverBytes += chunk.length;
      backBuffer = Buffer.concat([backBuffer, chunk]);
      let offset = 0;
      while (offset + 5 <= backBuffer.length) {
        const type = backBuffer[offset];
        const length = backBuffer.readInt32BE(offset + 1);
        if (length < 4 || offset + 1 + length > backBuffer.length) break;
        if (type === 0x44 /* D */) counters.rows += 1;
        /* رسالة خطأ الخادم (E): تُحفظ آخرها ليساعد التشخيص — الحقول «المعالج»
         * ثم «الرسالة» أول حقلين نصيين فيها. */
        if (type === 0x45 /* E */) {
          if (process.env.MICRO_PROXY_DEBUG === "1")
            console.error(
              "[proxy] backend error frame",
              backBuffer
                .subarray(offset, offset + 1 + length)
                .toString("utf8")
                .replace(/\0/g, " | "),
            );
          const body = backBuffer.subarray(offset + 5, offset + 1 + length);
          const fields = body.toString("utf8").split("\0");
          const field = code => {
            const at = fields.indexOf(code);
            return at >= 0 ? (fields[at + 1] ?? "") : "";
          };
          proxyState.lastError = `${field("C")}: ${field("M")}`.trim();
        }
        offset += 1 + length;
      }
      if (offset > 0) backBuffer = backBuffer.subarray(offset);
      client.write(chunk);
    }
  });

  const proxyState = {
    connections: 0,
    /** آخر خطأ مرّ من الخادم (تشخيص). */
    lastError: null,
    perConnection: /** @type {Array<{ queries: number, rows: number, serverBytes: number }>} */ ([]),
  };
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = /** @type {net.AddressInfo} */ (server.address());

  return {
    host: "127.0.0.1",
    port: address.port,
    connectionString: `postgres://${userInfo}@127.0.0.1:${address.port}/${target.database}`,
    /** مجموع العدّادات الحالية (استعلامات/صفوف/بايت) منذ آخر تصفير. */
    totals() {
      const out = { queries: 0, rows: 0, serverBytes: 0 };
      for (const c of proxyState.perConnection) {
        out.queries += c.queries;
        out.rows += c.rows;
        out.serverBytes += c.serverBytes;
      }
      return out;
    },
    /** آخر خطأ مرّ من خادم PostgreSQL منذ آخر تصفير (أو null). */
    lastError() {
      return proxyState.lastError;
    },
    /** يصفّر العدّادات: الاتصالات المفتوحة تصير صفرًا (تبقى تُعدّ)، والمغلقة تُنسى. */
    reset() {
      proxyState.lastError = null;
      proxyState.perConnection = proxyState.perConnection.filter(c => !c.closed);
      for (const c of proxyState.perConnection) {
        c.queries = 0;
        c.rows = 0;
        c.serverBytes = 0;
      }
      proxyState.connections = 0;
    },
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

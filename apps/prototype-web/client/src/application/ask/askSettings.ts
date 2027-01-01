/**
 * قسم «المساعد الذكي» في الإعدادات (أمر الشاشة 31/12/2026 — DOC-079/WS-277، ح7).
 *
 * حالة الإذن وإيقافه (يوقف الطلب التالي فوراً: الخادم يرفض ما بعده)،
 * و«ما يتذكّره المساعد» مع حذف كل سطر وتراجعه، وحذف محادثات الحساب من
 * الهاتف. والمساعد مطفأً: يبقى حذف المحادثات فقط. الشبكة والتخزين والحساب
 * بالحقن؛ مخزن حالة صغير يشترك فيه القسم. بلا React ولا DOM.
 */
import type { AskAssistantStatus, AskMemoryLine } from "@micro-domain/ask/index.js";
import type { AskApi } from "./askApi";
import type { AskHistoryPort } from "./askHistoryService";

export interface AskSettingsState {
  /** حالة المساعد من الخادم؛ null = لم تُقرأ بعد أو تعذّرت. */
  status: AskAssistantStatus | null;
  memory: AskMemoryLine[];
  /** آخر سطر حُذف ليُتراجَع عنه؛ null = لا شيء. */
  undone: string | null;
  /** «احذف كل المحادثات» بانتظار التأكيد. */
  confirming: boolean;
  busy: boolean;
}

export interface AskSettingsDependencies {
  api: Pick<AskApi, "getAssistant" | "revokeConsent" | "listMemory" | "addMemory" | "deleteMemory">;
  history?: AskHistoryPort;
  account?: () => string | null;
}

export class AskSettings {
  private state: AskSettingsState = {
    status: null,
    memory: [],
    undone: null,
    confirming: false,
    busy: false,
  };
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: AskSettingsDependencies) {}

  getState = (): AskSettingsState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<AskSettingsState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** حالة المساعد وسطور ذاكرته؛ المساعد مطفأً لا تُقرأ الذاكرة. */
  async load(): Promise<void> {
    try {
      const status = await this.deps.api.getAssistant();
      this.set({ status });
      if (!status.enabled) return;
      const memory = await this.deps.api.listMemory().catch(() => null);
      if (memory) this.set({ memory });
    } catch {
      this.set({ status: null });
    }
  }

  /** إيقاف المساعد: يُسحب الإذن في الخادم فُيرفض أي طلب تالٍ فوراً. */
  async revoke(): Promise<void> {
    this.set({ busy: true });
    try {
      await this.deps.api.revokeConsent();
      this.set({
        status: this.state.status ? { ...this.state.status, consent: "revoked" } : null,
        memory: [],
      });
    } catch {
      /* تعذّر الإيقاف: الحالة كما هي، ولا وعد بالإيقاف. */
    } finally {
      this.set({ busy: false });
    }
  }

  /** حذف سطر من الذاكرة، ونصّه محفوظ لـ[تراجع]. */
  async deleteMemory(id: string): Promise<void> {
    const line = this.state.memory.find(item => item.id === id);
    if (!line) return;
    this.set({ busy: true });
    try {
      await this.deps.api.deleteMemory(id);
      this.set({ memory: this.state.memory.filter(item => item.id !== id), undone: line.text });
    } catch {
      /* تعذّر الحذف: السطر يبقى. */
    } finally {
      this.set({ busy: false });
    }
  }

  /** [تراجع] بعد «حُذفت.»: السطر يعود بسطر جديد بالنصّ نفسه. */
  async undoDelete(): Promise<void> {
    const text = this.state.undone;
    if (text === null) return;
    this.set({ busy: true, undone: null });
    try {
      await this.deps.api.addMemory(text);
      const memory = await this.deps.api.listMemory().catch(() => null);
      this.set({ memory: memory ?? this.state.memory });
    } catch {
      /* تعذّر التراجع: لا وعد بالعودة. */
    } finally {
      this.set({ busy: false });
    }
  }

  askClearConversations(): void {
    this.set({ confirming: true });
  }

  cancelClearConversations(): void {
    this.set({ confirming: false });
  }

  /** حذف كل محادثات الحساب من الهاتف (مخزن «اسأل» المحلي). */
  async confirmClearConversations(): Promise<void> {
    this.set({ confirming: false, busy: true });
    const account = this.deps.account?.() ?? null;
    if (account && this.deps.history) await this.deps.history.clearAll(account).catch(() => false);
    this.set({ busy: false });
  }
}

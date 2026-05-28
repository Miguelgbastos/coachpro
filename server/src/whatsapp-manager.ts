import makeWASocket, {
  DisconnectReason,
  WASocket,
  makeCacheableSignalKeyStore,
  Browsers,
  proto,
  WAMessageKey,
  downloadMediaMessage,
  getContentType,
  isJidStatusBroadcast,
  STORIES_JID,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "baileys";
import pino from "pino";
import QRCode from "qrcode";
import { WhatsAppInstance, WhatsAppMessage } from "./types.js";
import { EventEmitter } from "events";
import { existsSync, readdirSync, readFileSync, appendFileSync } from "fs";
import { join } from "path";
import { supabaseAdmin } from "./supabase-admin.js";
import { loadAuthState, saveCredsForMigration, migrateKeysFromFiles } from "./baileys-auth-supabase.js";

// Cache para metadados de grupo (evita rate limit)
interface GroupMetadataCache {
  [jid: string]: {
    data: any;
    timestamp: number;
  };
}

// Cache para mensagens (necessário para getMessage)
interface MessageCache {
  [key: string]: proto.IMessage;
}

// Mapeamento LID <-> PN (Phone Number)
// Na v7, WhatsApp usa LIDs (Local Identifiers) para identificar usuários
interface LidPnMapping {
  [key: string]: string; // LID -> PN ou PN -> LID
}

// Cache para fotos de perfil
interface ProfilePictureCache {
  [jid: string]: {
    url: string | null; // null = sem foto
    timestamp: number;
  };
}

// Cache para nomes de contatos
interface ContactNameCache {
  [jid: string]: {
    name: string;
    notify?: string; // Nome de notificação (pushName)
    verifiedName?: string; // Nome verificado (business)
  };
}

// Tipos de mídia suportados
type MediaType = "image" | "video" | "audio" | "document" | "sticker";

export class WhatsAppManager extends EventEmitter {
  private instances: Map<
    string,
    { socket: WASocket | null; instance: WhatsAppInstance }
  > = new Map();
  private authDir: string;
  private groupMetadataCache: GroupMetadataCache = {};
  private messageCache: MessageCache = {};
  private lidPnMapping: LidPnMapping = {};
  private profilePictureCache: ProfilePictureCache = {};
  private contactNameCache: ContactNameCache = {};
  private readonly GROUP_CACHE_TTL = 5 * 60 * 1000; // 5 minutos
  private readonly MESSAGE_CACHE_SIZE = 1000; // Limite de mensagens em cache
  private readonly PROFILE_PIC_CACHE_TTL = 30 * 60 * 1000; // 30 minutos para fotos de perfil
  private waVersion: [number, number, number] | null = null;
  // Limite de conversas para processar do histórico (melhora performance)
  // Aumentado para puxar mais conversas; defina MAX_HISTORY_CONVERSATIONS no .env para outro valor (ex: 500)
  private readonly MAX_HISTORY_CONVERSATIONS = parseInt(
    process.env.MAX_HISTORY_CONVERSATIONS || "200",
    10,
  );

  /** Cache do último historyBatch por instância: reenviado a clientes que conectam depois. */
  private lastHistoryBatchByInstance = new Map<
    string,
    Array<{ sessionId: string; contactName: string; contactJid: string; messages: WhatsAppMessage[] }>
  >();

  constructor(authDir: string = "./auth") {
    super();
    this.authDir = authDir;
  }

  /**
   * Restaura todas as instâncias previamente autenticadas
   * Considera sessões no disco (legado) e no Supabase (auth state próprio)
   */
  async restoreAllSessions(): Promise<void> {
    console.log("🔄 Verificando sessões salvas...");

    const instanceIdsToRestore = new Set<string>();

    if (existsSync(this.authDir)) {
      try {
        const directories = readdirSync(this.authDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
        for (const instanceId of directories) {
          const credsPath = join(this.authDir, instanceId, "creds.json");
          if (existsSync(credsPath)) {
            try {
              const credsContent = readFileSync(credsPath, "utf-8");
              const creds = JSON.parse(credsContent);
              if (creds.registered === true) instanceIdsToRestore.add(instanceId);
            } catch {
              /* ignore */
            }
          }
        }
      } catch (err) {
        console.error("❌ Erro ao listar diretório auth:", err);
      }
    }

    if (supabaseAdmin) {
      try {
        const db = supabaseAdmin as { from(table: string): any };
        const { data: rows } = await db
          .from("baileys_auth_creds")
          .select("instance_id, creds");
        for (const row of rows || []) {
          const creds = row?.creds as { registered?: boolean } | null;
          if (creds?.registered === true) instanceIdsToRestore.add(row.instance_id);
        }
      } catch (err) {
        if (process.env.LOG_LEVEL === "debug") {
          console.debug("Supabase auth list:", (err as Error).message);
        }
      }
    }

    for (const instanceId of instanceIdsToRestore) {
      try {
        console.log(`📱 Restaurando sessão: ${instanceId}`);
        await this.restoreInstance(instanceId);
      } catch (err) {
        console.error(`❌ Erro ao restaurar ${instanceId}:`, err);
      }
    }
    console.log("✅ Restauração de sessões concluída");
  }

  /**
   * Restaura uma instância específica (credenciais no disco ou no Supabase)
   */
  async restoreInstance(instanceId: string): Promise<WhatsAppInstance | null> {
    if (this.instances.has(instanceId)) {
      console.log(`⚠️ Instância ${instanceId} já existe na memória`);
      return this.instances.get(instanceId)!.instance;
    }

    const hasFileCreds = existsSync(join(this.authDir, instanceId, "creds.json"));
    let hasSupabaseCreds = false;
    if (supabaseAdmin) {
      const db = supabaseAdmin as { from(table: string): any };
      const { data } = await db
        .from("baileys_auth_creds")
        .select("instance_id")
        .eq("instance_id", instanceId)
        .maybeSingle();
      hasSupabaseCreds = data != null;
    }

    if (!hasFileCreds && !hasSupabaseCreds) {
      console.log(`❌ Nenhuma credencial encontrada para ${instanceId}`);
      return null;
    }

    try {
      const instance: WhatsAppInstance = {
        id: instanceId,
        name: `Instância ${instanceId.slice(-6)}`,
        status: "connecting",
      };

      this.instances.set(instanceId, { socket: null, instance });

      await this.initializeSocket(instanceId);

      return instance;
    } catch (error) {
      console.error(`❌ Erro ao restaurar instância ${instanceId}:`, error);
      this.instances.delete(instanceId);
      return null;
    }
  }

  /**
   * Obtém IDs de todas as sessões salvas (disco + Supabase)
   */
  async getSavedSessionIds(): Promise<string[]> {
    const ids = new Set<string>();

    if (existsSync(this.authDir)) {
      try {
        const directories = readdirSync(this.authDir, { withFileTypes: true })
          .filter((dirent) => dirent.isDirectory())
          .map((dirent) => dirent.name);
        for (const instanceId of directories) {
          const credsPath = join(this.authDir, instanceId, "creds.json");
          if (existsSync(credsPath)) {
            try {
              const credsContent = readFileSync(credsPath, "utf-8");
              const creds = JSON.parse(credsContent);
              if (creds.registered === true) ids.add(instanceId);
            } catch {
              /* ignore */
            }
          }
        }
      } catch {
        /* ignore */
      }
    }

    if (supabaseAdmin) {
      try {
        const db = supabaseAdmin as { from(table: string): any };
        const { data: rows } = await db
          .from("baileys_auth_creds")
          .select("instance_id, creds");
        for (const row of rows || []) {
          const creds = row?.creds as { registered?: boolean } | null;
          if (creds?.registered === true) ids.add(row.instance_id);
        }
      } catch {
        /* ignore */
      }
    }

    return Array.from(ids);
  }

  /**
   * Obtém mensagem do cache ou do banco (necessário para reenvio e descriptografia de votos de enquete)
   * Implementação conforme documentação Baileys History Sync: manter registro para getMessage.
   * Cache em memória por instância + persistência em Supabase (baileys_message_cache).
   */
  private getMessage = async (
    instanceId: string,
    key: WAMessageKey,
  ): Promise<proto.IMessage | undefined> => {
    const rj = key.remoteJid ?? "";
    const mid = key.id ?? "";
    const cacheKey = `${instanceId}-${rj}-${mid}`;
    const cached = this.messageCache[cacheKey];
    if (cached) return cached;

    if (supabaseAdmin) {
      try {
        const db = supabaseAdmin as { from(table: string): any };
        const { data, error } = await db
          .from("baileys_message_cache")
          .select("message_payload")
          .eq("instance_id", instanceId)
          .eq("remote_jid", rj)
          .eq("message_id", mid)
          .maybeSingle();
        if (!error && data?.message_payload) {
          const payload = data.message_payload as unknown as proto.IMessage;
          this.messageCache[cacheKey] = payload;
          return payload;
        }
      } catch (e) {
        if (process.env.LOG_LEVEL === "debug") {
          console.debug("getMessage Supabase fallback:", (e as Error).message);
        }
      }
    }
    return undefined;
  };

  /**
   * Armazena mensagem no cache e no banco (getMessage / History Sync).
   */
  private storeMessage(
    instanceId: string,
    key: WAMessageKey,
    message: proto.IMessage,
  ): void {
    const rj = key.remoteJid ?? "";
    const mid = key.id ?? "";
    const cacheKey = `${instanceId}-${rj}-${mid}`;

    const keys = Object.keys(this.messageCache);
    if (keys.length >= this.MESSAGE_CACHE_SIZE) {
      keys.slice(0, 100).forEach((k) => delete this.messageCache[k]);
    }
    this.messageCache[cacheKey] = message;

    if (supabaseAdmin) {
      const payload = JSON.parse(JSON.stringify(message));
      const db = supabaseAdmin as { from(table: string): any };
      db.from("baileys_message_cache")
        .upsert(
          {
            instance_id: instanceId,
            remote_jid: rj,
            message_id: mid,
            from_me: key.fromMe ?? false,
            message_payload: payload,
          },
          { onConflict: "instance_id,remote_jid,message_id" },
        )
        .then((result: { error?: { message?: string } }) => {
          if (result?.error && process.env.LOG_LEVEL === "debug") {
            console.debug("storeMessage Supabase:", result.error.message);
          }
        });
    }
  }

  /**
   * Obtém metadados de grupo do cache (evita rate limit e bans)
   */
  private getCachedGroupMetadata = async (
    jid: string,
  ): Promise<any | undefined> => {
    const cached = this.groupMetadataCache[jid];
    if (cached && Date.now() - cached.timestamp < this.GROUP_CACHE_TTL) {
      return cached.data;
    }
    return undefined;
  };

  /**
   * Armazena metadados de grupo no cache
   */
  private cacheGroupMetadata(jid: string, metadata: any): void {
    this.groupMetadataCache[jid] = {
      data: metadata,
      timestamp: Date.now(),
    };
  }

  /**
   * Armazena mapeamento LID <-> PN
   * Na v7, o WhatsApp usa LIDs para privacidade dos usuários
   */
  private storeLidPnMapping(lid: string, pn: string): void {
    this.lidPnMapping[lid] = pn;
    this.lidPnMapping[pn] = lid;
  }

  /**
   * Obtém o PN (número de telefone) a partir de um LID
   */
  public getPnFromLid(lid: string): string | undefined {
    return this.lidPnMapping[lid];
  }

  /**
   * Obtém o LID a partir de um PN (número de telefone)
   */
  public getLidFromPn(pn: string): string | undefined {
    return this.lidPnMapping[pn];
  }

  /**
   * Armazena informações de um contato no cache
   * Mescla com informações existentes para não perder dados
   */
  private storeContactInfo(contact: any): void {
    if (!contact?.id) return;

    const jid = contact.id;
    const existing = this.contactNameCache[jid] || {
      name: "",
      notify: undefined,
      verifiedName: undefined,
    };

    // Mesclar informações, priorizando novos valores não-vazios
    const updated = {
      name: contact.name || existing.name || "",
      notify: contact.notify || existing.notify,
      verifiedName: contact.verifiedName || existing.verifiedName,
    };

    // Só armazenar se tivermos algum nome
    if (updated.name || updated.notify || updated.verifiedName) {
      this.contactNameCache[jid] = updated;

      // Se o JID for LID e tivermos um PN, armazenar também pelo PN
      if (jid.includes("@lid") && contact.phoneNumber) {
        const pnJid = contact.phoneNumber + "@s.whatsapp.net";
        this.contactNameCache[pnJid] = this.contactNameCache[jid];
      }
    }
  }

  /**
   * Obtém o nome salvo de um contato
   * Prioridade: nome salvo > nome de notificação (pushName) > nome verificado (business)
   */
  public getContactName(jid: string): string | undefined {
    const cached = this.contactNameCache[jid];
    if (!cached) return undefined;

    // Prioridade: nome salvo na agenda > pushName > verifiedName
    return cached.name || cached.notify || cached.verifiedName;
  }

  /**
   * Extrai o identificador mais útil (PN se disponível, senão LID)
   * Usa remoteJidAlt para DMs e participantAlt para grupos
   * IMPORTANTE: Sempre verifica se é grupo ANTES de usar alternativos
   */
  private extractBestIdentifier(key: any, socket: WASocket): string {
    // PRIMEIRO: Verificar se o remoteJid original é status ou grupo
    // Se for status ou grupo, retornar o remoteJid original (não usar alternativos)
    const originalRemoteJid = key.remoteJid || "";

    // FILTRO CRÍTICO: Verificar status ANTES de qualquer processamento
    // Status aparecem como status@broadcast conforme documentação do Baileys
    if (
      isJidStatusBroadcast(originalRemoteJid) ||
      originalRemoteJid.includes("status@") ||
      originalRemoteJid.includes("@broadcast") ||
      originalRemoteJid === STORIES_JID
    ) {
      return originalRemoteJid; // Retornar status para ser filtrado depois
    }

    if (originalRemoteJid.includes("@g.us")) {
      return originalRemoteJid; // Retornar grupo para ser filtrado depois
    }

    // Para DMs, verificar se tem remoteJidAlt (PN alternativo)
    // Só usar se o original NÃO for grupo ou status
    if (key.remoteJidAlt) {
      // Verificar se o alternativo também não é grupo ou status (por segurança)
      if (
        !key.remoteJidAlt.includes("@g.us") &&
        !isJidStatusBroadcast(key.remoteJidAlt) &&
        !key.remoteJidAlt.includes("status@") &&
        !key.remoteJidAlt.includes("@broadcast") &&
        key.remoteJidAlt !== STORIES_JID
      ) {
        return key.remoteJidAlt;
      }
    }

    // Tentar obter do mapeamento interno do socket
    const remoteJid = originalRemoteJid;

    // Se for um LID, tentar converter para PN
    if (remoteJid.includes("@lid")) {
      const pn = this.getPnFromLid(remoteJid);
      if (pn && !pn.includes("@g.us")) {
        return pn;
      }

      // Tentar usar o repositório interno do socket
      try {
        const lidMapping = (socket as any).signalRepository?.lidMapping;
        if (lidMapping?.getPNForLID) {
          const mappedPn = lidMapping.getPNForLID(remoteJid);
          if (mappedPn && !mappedPn.includes("@g.us")) {
            this.storeLidPnMapping(remoteJid, mappedPn);
            return mappedPn;
          }
        }
      } catch (err) {
        // Ignorar erros de mapeamento
      }
    }

    return remoteJid;
  }

  async createInstance(
    instanceId: string,
    instanceName: string,
  ): Promise<WhatsAppInstance> {
    if (this.instances.has(instanceId)) {
      throw new Error("Instância já existe");
    }

    const instance: WhatsAppInstance = {
      id: instanceId,
      name: instanceName,
      status: "connecting",
    };

    const entry = { socket: null as WASocket | null, instance };
    this.instances.set(instanceId, entry);

    // Inicializar socket em background para o POST retornar rápido e o QR chegar via WebSocket
    this.initializeSocket(instanceId).catch((err) => {
      console.error(`Erro ao inicializar socket ${instanceId}:`, err);
      entry.instance.status = "disconnected";
      this.emit("error", instanceId, err);
    });

    return instance;
  }

  /**
   * Conecta usando Pairing Code ao invés de QR Code
   * O número DEVE estar no formato E.164 sem o '+' (ex: 5511999999999)
   *
   * IMPORTANTE:
   * - Deve ser chamado após o evento 'connecting' ou quando houver QR
   * - O número deve estar no formato E.164 SEM o sinal de + (+1 (234) 567-8901 -> 12345678901)
   * - Para pairing code, o browser config deve ser válido (ex: Browsers.macOS("Google Chrome"))
   * - Após parear completamente, pode voltar ao browser config normal
   *
   * @param instanceId ID da instância
   * @param phoneNumber Número no formato E.164 sem '+'
   */
  async requestPairingCode(
    instanceId: string,
    phoneNumber: string,
  ): Promise<string | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket) {
      console.error(
        `Instância ${instanceId} não encontrada ou socket não inicializado`,
      );
      return null;
    }

    try {
      // Remover caracteres não numéricos e garantir formato E.164 sem '+'
      // Exemplo: +1 (234) 567-8901 -> 12345678901
      const cleanNumber = phoneNumber.replace(/\D/g, "");
      console.log(`📱 Solicitando código de pareamento para ${cleanNumber}`);

      const code = await entry.socket.requestPairingCode(cleanNumber);
      console.log(`🔑 Código de pareamento gerado: ${code}`);

      this.emit("pairingCode", instanceId, code);
      return code;
    } catch (error) {
      console.error(`Erro ao solicitar código de pareamento:`, error);
      return null;
    }
  }

  private async initializeSocket(instanceId: string) {
    const entry = this.instances.get(instanceId);
    if (!entry) return;

    try {
      // Buscar versão mais recente do WhatsApp Web (a embutida no Baileys pode ficar obsoleta e causar 405)
      if (!this.waVersion) {
        try {
          const { version } = await fetchLatestBaileysVersion();
          this.waVersion = version as [number, number, number];
          console.log(`📦 Versão WhatsApp Web: ${this.waVersion.join(".")}`);
        } catch (err) {
          console.warn("⚠️ Não foi possível buscar versão; usando padrão do Baileys");
        }
      }

      // Auth state: Supabase (conforme documentação - não usar useMultiFileAuthState em produção)
      // Migração única: se existir sessão em arquivo e não existir no Supabase, copia para o Supabase
      const authFolder = join(this.authDir, instanceId);
      const hasFileCreds = existsSync(join(authFolder, "creds.json"));
    if (supabaseAdmin && hasFileCreds) {
      const db = supabaseAdmin as { from(table: string): any };
      const { data: existing } = await db
        .from("baileys_auth_creds")
        .select("instance_id")
        .eq("instance_id", instanceId)
        .maybeSingle();
        if (!existing) {
          try {
            console.log(`📦 Migrando auth da pasta para Supabase: ${instanceId}`);
            const { state: fileState, saveCreds: fileSaveCreds } =
              await useMultiFileAuthState(authFolder);
            await saveCredsForMigration(instanceId, fileState.creds);
            await migrateKeysFromFiles(
              instanceId,
              authFolder,
              (p) => readdirSync(p),
              (p, enc) => readFileSync(p, enc as "utf-8"),
              (...parts: string[]) => join(...parts),
            );
            console.log(`✅ Auth migrado para Supabase: ${instanceId}`);
          } catch (migErr) {
            console.warn("⚠️ Migração auth arquivo→Supabase falhou:", (migErr as Error).message);
          }
        }
      }

      const { state, saveCreds } = await loadAuthState(instanceId);

      const logger = pino({
        level: process.env.LOG_LEVEL || "warn",
      });

      const socket = makeWASocket({
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(
            state.keys,
            pino({ level: "silent" }),
          ),
        },
        logger,
        getMessage: (key) => this.getMessage(instanceId, key),
        printQRInTerminal: false,
        browser: Browsers.macOS("Desktop"),
        syncFullHistory: true,
        markOnlineOnConnect: false,
        cachedGroupMetadata: this.getCachedGroupMetadata,
        ...(this.waVersion ? { version: this.waVersion } : {}),
      });

      entry.socket = socket;

      // ==================== EVENTOS DE CREDENCIAIS ====================

      // Salvar credenciais quando atualizadas
      // Este evento é disparado toda vez que as credenciais são atualizadas
      // IMPORTANTE: Em produção, salve no seu banco de dados aqui
      socket.ev.on("creds.update", saveCreds);

      // ==================== EVENTOS DE MAPEAMENTO LID/PN (v7) ====================

      // Escutar mapeamento LID <-> PN (novo na v7)
      socket.ev.on("lid-mapping.update", (mapping: any) => {
        console.log(
          `🔗 Mapeamento LID-PN recebido para instância ${instanceId}`,
        );
        if (mapping && typeof mapping === "object") {
          for (const [lid, pn] of Object.entries(mapping)) {
            if (typeof pn === "string") {
              this.storeLidPnMapping(lid, pn);
            }
          }
        }
        this.emit("lidMappingUpdate", instanceId, mapping);
      });

      // ==================== EVENTOS DE CONEXÃO ====================

      socket.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        // NOTA: Em eventos de QR, os campos connection e lastDisconnect estarão vazios
        // Em produção, envie a string QR para o frontend e gere o QR lá

        if (qr) {
          try {
            // Gerar QR Code rápido: nível L e tamanho menor para exibição mais rápida
            const qrCodeDataUrl = await QRCode.toDataURL(qr, {
              errorCorrectionLevel: "L",
              margin: 1,
              width: 256,
            });
            // IMPORTANTE: Substituir QR antigo pelo novo
            // Isso garante que quando o countdown chegar a zero e buscar via API,
            // o novo QR será retornado, não o antigo
            const previousQrExists = !!entry.instance.qrCode;
            entry.instance.status = "qr_ready";
            entry.instance.qrCode = qrCodeDataUrl;

            this.emit("qr", instanceId, qrCodeDataUrl);
            console.log(
              `QR Code gerado para instância ${instanceId}${previousQrExists ? " (substituindo QR anterior)" : ""}`,
            );
          } catch (err) {
            console.error("Erro ao gerar QR Code:", err);
          }
        }

        if (connection === "close") {
          const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;

          // Tratar diferentes razões de desconexão conforme documentação Baileys
          if (statusCode === DisconnectReason.loggedOut) {
            // Usuário fez logout - remover instância
            console.log(`🚪 Usuário fez logout da instância ${instanceId}`);
            entry.instance.status = "disconnected";
            entry.instance.qrCode = undefined;
            this.instances.delete(instanceId);
            this.emit("loggedOut", instanceId);
          } else if (statusCode === DisconnectReason.restartRequired) {
            // Reconexão necessária após escanear QR (comportamento normal)
            // WhatsApp força desconexão após escanear QR para apresentar credenciais
            // Não se preocupe, isso não é um erro - é o comportamento esperado
            console.log(
              `🔄 Reconexão necessária para instância ${instanceId} (após QR scan)`,
            );
            entry.instance.status = "connecting";
            // Reconectar imediatamente - o socket antigo é inútil após este evento
            // Criar um novo socket é obrigatório aqui
            this.initializeSocket(instanceId);
          } else if (
            statusCode === 405 ||
            statusCode === 403 ||
            statusCode === 401
          ) {
            // Erros fatais: não reconectar para evitar loop infinito
            console.log(
              `🚫 Erro fatal na instância ${instanceId}, código: ${statusCode}. Removendo instância.`,
            );
            entry.instance.status = "disconnected";
            entry.instance.qrCode = undefined;
            this.instances.delete(instanceId);
            this.emit("disconnected", instanceId);
          } else {
            // Outras razões de desconexão - tentar reconectar (com limite)
            const retryKey = `__retries_${instanceId}`;
            const retries = ((this as any)[retryKey] || 0) + 1;
            (this as any)[retryKey] = retries;

            if (retries > 5) {
              console.log(
                `🚫 Instância ${instanceId} excedeu limite de reconexão (${retries}). Parando.`,
              );
              entry.instance.status = "disconnected";
              entry.instance.qrCode = undefined;
              this.instances.delete(instanceId);
              this.emit("disconnected", instanceId);
              delete (this as any)[retryKey];
            } else {
              console.log(
                `⚠️ Desconectado instância ${instanceId}, código: ${statusCode}. Tentativa ${retries}/5...`,
              );
              entry.instance.status = "disconnected";
              entry.instance.qrCode = undefined;
              this.emit("disconnected", instanceId);
              setTimeout(() => this.initializeSocket(instanceId), 3000);
            }
          }
        } else if (connection === "open") {
          console.log(`✅ Conexão estabelecida para instância ${instanceId}`);
          entry.instance.status = "connected";
          entry.instance.qrCode = undefined;
          entry.instance.connectedAt = new Date().toISOString();
          delete (this as any)[`__retries_${instanceId}`];

          // Na v7, user.id pode ser LID ou PN
          const userId = socket.user?.id || "";
          const phoneNumber = userId.split(":")[0].split("@")[0];
          entry.instance.phoneNumber = phoneNumber;

          console.log(`📱 Telefone conectado: ${phoneNumber}`);
          this.emit("connected", instanceId, phoneNumber);
        } else if (connection === "connecting") {
          console.log(`🔄 Conectando instância ${instanceId}...`);
        }
      });

      // ==================== EVENTOS DE MENSAGENS ====================

      // messages.upsert - Mensagens novas ou sincronizadas
      // Doc: https://baileys.wiki/docs/socket/receiving-updates
      // type: 'notify' = novas mensagens, 'append' = mensagens antigas/já vistas
      // messages é um array - processe TODAS as mensagens, não apenas a primeira!
      socket.ev.on("messages.upsert", async ({ type, messages }) => {
        console.log(
          `📨 Evento messages.upsert para instância ${instanceId}:`,
          messages.length,
          "mensagens",
          "tipo:",
          type,
        );

        const allMessages = messages.filter((msg) => msg.message);

        for (const msg of allMessages) {
          // Sempre armazenar no cache (necessário para getMessage), independente de type
          if (msg.key && msg.message) {
            this.storeMessage(instanceId, msg.key, msg.message);
          }

          const isFromMe = msg.key.fromMe || false;

          // FILTRO CRÍTICO: Verificar se é grupo ANTES de processar
          // Verificar o remoteJid original primeiro (não usar extractBestIdentifier ainda)
          const originalRemoteJid = msg.key.remoteJid || "";

          // FILTRO CRÍTICO: Ignorar mensagens de status ANTES de processar
          // Usar função do Baileys para detectar status de forma mais robusta
          if (
            isJidStatusBroadcast(originalRemoteJid) ||
            originalRemoteJid.includes("status@") ||
            originalRemoteJid.includes("@broadcast") ||
            originalRemoteJid === STORIES_JID
          ) {
            console.log(
              "Ignorando mensagem de status (originalRemoteJid):",
              originalRemoteJid,
            );
            continue;
          }

          // #region agent log
          fetch(
            "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                location: "whatsapp-manager.ts:637",
                message: "Verificando se é grupo",
                data: {
                  originalRemoteJid,
                  participant: msg.key.participant,
                  isGroup:
                    originalRemoteJid.includes("@g.us") ||
                    (msg.key.participant &&
                      msg.key.participant.includes("@g.us")),
                },
                timestamp: Date.now(),
                sessionId: "debug-session",
                runId: "run1",
                hypothesisId: "A",
              }),
            },
          ).catch(() => {});
          // #endregion

          if (originalRemoteJid.includes("@g.us")) {
            console.log(
              "Ignorando mensagem de grupo (original):",
              originalRemoteJid,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:640",
                  message: "GRUPO FILTRADO - remoteJid original",
                  data: { originalRemoteJid },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "A",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // Verificar também participant (para mensagens em grupos)
          if (msg.key.participant && msg.key.participant.includes("@g.us")) {
            console.log(
              "Ignorando mensagem de grupo (participant):",
              msg.key.participant,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:647",
                  message: "GRUPO FILTRADO - participant",
                  data: { participant: msg.key.participant },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "A",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // Na v7, usar extractBestIdentifier para lidar com LIDs
          const remoteJid = this.extractBestIdentifier(msg.key, socket);

          // FILTRO: Ignorar mensagens de status do WhatsApp
          // Usar função do Baileys para detectar status de forma mais robusta
          if (
            !remoteJid ||
            isJidStatusBroadcast(remoteJid) ||
            remoteJid.includes("status@") ||
            remoteJid.includes("@broadcast") ||
            remoteJid === STORIES_JID
          ) {
            console.log("Ignorando mensagem de status:", remoteJid);
            continue;
          }

          // FILTRO: Ignorar mensagens de grupo (verificação adicional após extractBestIdentifier)
          if (remoteJid.includes("@g.us")) {
            console.log(
              "Ignorando mensagem de grupo (após extractBestIdentifier):",
              remoteJid,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:665",
                  message: "GRUPO FILTRADO - após extractBestIdentifier",
                  data: { remoteJid, originalRemoteJid },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "A",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // #region agent log
          fetch(
            "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                location: "whatsapp-manager.ts:668",
                message: "Mensagem aceita - não é grupo",
                data: { remoteJid, originalRemoteJid },
                timestamp: Date.now(),
                sessionId: "debug-session",
                runId: "run1",
                hypothesisId: "A",
              }),
            },
          ).catch(() => {});
          // #endregion

          // Capturar pushName (nome de notificação) e armazenar no cache
          // O pushName vem junto com cada mensagem e é o nome que o contato definiu no WhatsApp
          const msgAny = msg as any;
          if (msgAny.pushName && remoteJid) {
            this.storeContactInfo({
              id: remoteJid,
              notify: msgAny.pushName,
            });
          }

          // Determinar remetente e destinatário corretamente
          const myJid = socket.user?.id || "";
          const fromJid = isFromMe ? myJid : remoteJid;
          const toJid = isFromMe ? remoteJid : myJid;

          // Extrair informações de mídia se houver
          // Se a mídia estiver faltando, use socket.updateMediaMessage() para baixá-la
          const mediaInfo = this.extractMediaInfo(msg.message);

          // Verificar se mídia está faltando e tentar atualizar
          if (
            mediaInfo &&
            msg.message &&
            !(msg.message as any)[`${mediaInfo.type}Message`]?.url
          ) {
            try {
              const updated = await socket.updateMediaMessage(msg as any);
              if (updated) {
                console.log(`🖼️ Mídia atualizada para mensagem ${msg.key.id}`);
                // Re-processar mensagem com mídia atualizada se necessário
              }
            } catch (err) {
              console.warn(`⚠️ Não foi possível atualizar mídia:`, err);
            }
          }

          // FILTRO: Ignorar mensagens de protocolo (protocolMessage)
          // protocolMessage são mensagens de sistema (status updates, revogações, etc)
          // que não devem ser exibidas como mensagens normais
          if (msg.message?.protocolMessage) {
            console.log(
              "Ignorando mensagem de protocolo (protocolMessage):",
              msg.key.id,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:850",
                  message: "PROTOCOL MESSAGE FILTRADO",
                  data: {
                    remoteJid,
                    originalRemoteJid,
                    messageId: msg.key.id,
                    protocolMessageType: Object.keys(
                      msg.message.protocolMessage || {},
                    ),
                  },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "F",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // Extrair texto da mensagem
          const messageBody = this.extractMessageText(msg.message);

          // FILTRO: Ignorar mensagens vazias ou apenas espaços
          if (!messageBody || messageBody.trim() === "") {
            continue;
          }

          // FILTRO: Ignorar mensagens que são apenas "[Mídia ou mensagem não suportada]"
          // Essas mensagens geralmente são protocolMessages ou atualizações de status
          if (
            messageBody === "[Mídia ou mensagem não suportada]" ||
            messageBody.trim() === "[Mídia ou mensagem não suportada]"
          ) {
            console.log(
              "Ignorando mensagem não suportada (possível status):",
              msg.key.id,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:875",
                  message: "MENSAGEM NÃO SUPORTADA FILTRADA",
                  data: {
                    remoteJid,
                    originalRemoteJid,
                    messageId: msg.key.id,
                    messageBody,
                  },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "F",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // FILTRO ADICIONAL: Verificar se é status mesmo sem JID de status
          // Status podem vir como mensagens normais quando visualizados
          // Verificar se o remoteJid original (antes de extractBestIdentifier) contém status
          // Mesmo que extractBestIdentifier tenha normalizado, o original pode ter status
          const msgKeyRemoteJid = msg.key.remoteJid || "";
          if (
            isJidStatusBroadcast(msgKeyRemoteJid) ||
            msgKeyRemoteJid.includes("status@") ||
            msgKeyRemoteJid.includes("@broadcast") ||
            msgKeyRemoteJid === STORIES_JID
          ) {
            console.log(
              "Ignorando mensagem de status (msg.key.remoteJid):",
              msgKeyRemoteJid,
            );
            // #region agent log
            fetch(
              "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  location: "whatsapp-manager.ts:850",
                  message: "STATUS FILTRADO - msg.key.remoteJid",
                  data: {
                    msgKeyRemoteJid,
                    remoteJid,
                    originalRemoteJid,
                  },
                  timestamp: Date.now(),
                  sessionId: "debug-session",
                  runId: "run1",
                  hypothesisId: "F",
                }),
              },
            ).catch(() => {});
            // #endregion
            continue;
          }

          // #region agent log
          // Log detalhado para identificar status que não têm JID de status
          fetch(
            "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                location: "whatsapp-manager.ts:875",
                message: "Mensagem processada - verificando propriedades",
                data: {
                  remoteJid,
                  originalRemoteJid,
                  msgKeyRemoteJid,
                  fromJid,
                  toJid,
                  messageBody: messageBody.substring(0, 100),
                  hasExtendedText: !!msg.message?.extendedTextMessage,
                  messageKeys: Object.keys(msg.message || {}),
                },
                timestamp: Date.now(),
                sessionId: "debug-session",
                runId: "run1",
                hypothesisId: "F",
              }),
            },
          ).catch(() => {});
          // #endregion

          const message: WhatsAppMessage = {
            id: msg.key.id || `${Date.now()}-${Math.random()}`,
            from: fromJid,
            to: toJid,
            body: messageBody,
            timestamp: msg.messageTimestamp
              ? Number(msg.messageTimestamp) * 1000
              : Date.now(),
            isGroup: false,
            contactName: this.extractContactName(remoteJid),
            isFromMe: isFromMe,
            isHistorical: type === "append",
            mediaType: mediaInfo?.type,
            hasMedia: !!mediaInfo,
          };

          console.log(
            `💬 ${isFromMe ? "📤 ENVIADA" : "📥 RECEBIDA"} ${type === "append" ? "(histórico)" : ""} de ${message.contactName} (${remoteJid}): ${message.body.substring(0, 50)}${message.body.length > 50 ? "..." : ""}`,
          );
          // Emitir só para type === "notify" (mensagens novas); "append" = antigas/já vistas (evita duplicatas com history sync)
          if (type === "notify") {
            this.emit("message", instanceId, message);
          }
        }
      });

      // messages.update - Edições, deleções, mudança de status de recibo
      // Doc: https://baileys.wiki/docs/socket/receiving-updates
      // - Mensagem editada (update.update.message)
      // - Status de recibo (update.update.status)
      // - Mensagem deletada (update.update.messageStubType)
      socket.ev.on("messages.update", async (updates) => {
        for (const update of updates) {
          const messageId = update.key.id;
          const remoteJid = update.key.remoteJid;

          console.log(
            `🔄 Atualização de mensagem ${messageId} em ${remoteJid}`,
          );

          if (update.update?.status) {
            this.emit("messageStatus", instanceId, {
              messageId,
              remoteJid,
              status: update.update.status,
            });
          }

          if (update.update?.message) {
            this.emit("messageEdited", instanceId, {
              messageId,
              remoteJid,
              newMessage: this.extractMessageText(update.update.message),
            });
          }

          // Mensagem deletada/revogada (messageStubType REVOKE = 1)
          const stubType = (update.update as { messageStubType?: number })?.messageStubType;
          if (stubType === 1) {
            this.emit("messageDeleted", instanceId, {
              messageId,
              remoteJid: remoteJid ?? "",
              fromMe: update.key.fromMe ?? false,
            });
          }
        }
      });

      // messages.delete - Deleção de mensagens
      // Este evento declara a deleção de mensagens
      // deletion pode ser:
      // - { keys: WAMessageKey[] } - mensagens específicas deletadas
      // - { jid: string, all: true } - todas as mensagens de um chat deletadas
      socket.ev.on("messages.delete", (deletion) => {
        console.log(`🗑️ Mensagem(ns) deletada(s) para instância ${instanceId}`);

        // deletion pode ser { keys: WAMessageKey[] } ou { jid: string, all: true }
        if ("keys" in deletion) {
          for (const key of deletion.keys) {
            this.emit("messageDeleted", instanceId, {
              messageId: key.id,
              remoteJid: key.remoteJid,
              fromMe: key.fromMe,
            });
          }
        } else if ("all" in deletion && deletion.all) {
          this.emit("chatCleared", instanceId, {
            jid: (deletion as any).jid,
          });
        }
      });

      // messages.reaction - Reações a mensagens
      // Disparado quando uma reação é adicionada ou removida de uma mensagem
      socket.ev.on("messages.reaction", (reactions) => {
        for (const reaction of reactions) {
          console.log(`😀 Reação recebida para instância ${instanceId}`);
          this.emit("messageReaction", instanceId, {
            messageId: reaction.key.id,
            remoteJid: reaction.key.remoteJid,
            reaction: reaction.reaction,
          });
        }
      });

      // message-receipt.update - Atualizações de recibo (lido/entregue/reproduzido)
      // Este evento roda em grupos e outros contextos
      // Informa quem recebeu/visualizou/reproduziu as mensagens
      socket.ev.on("message-receipt.update", (updates) => {
        for (const update of updates) {
          console.log(`📬 Recibo atualizado para instância ${instanceId}`);
          this.emit("messageReceipt", instanceId, {
            messageId: update.key.id,
            remoteJid: update.key.remoteJid,
            receipt: update.receipt,
          });
        }
      });

      // ==================== EVENTOS DE CHATS ====================

      // chats.upsert - Novo chat aberto
      socket.ev.on("chats.upsert", (chats) => {
        console.log(
          `💬 ${chats.length} novo(s) chat(s) para instância ${instanceId}`,
        );
        this.emit("chatsUpsert", instanceId, chats);
      });

      // chats.update - Atualização de chat (unread count, última mensagem)
      socket.ev.on("chats.update", (updates) => {
        this.emit("chatsUpdate", instanceId, updates);
      });

      // chats.delete - Chat deletado
      socket.ev.on("chats.delete", (deletedChats) => {
        console.log(
          `🗑️ ${deletedChats.length} chat(s) deletado(s) para instância ${instanceId}`,
        );
        this.emit("chatsDelete", instanceId, deletedChats);
      });

      // ==================== EVENTOS DE CONTATOS ====================

      // contacts.upsert - Novo contato adicionado
      socket.ev.on("contacts.upsert", (contacts) => {
        console.log(
          `👤 ${contacts.length} contato(s) adicionado(s) para instância ${instanceId}`,
        );

        // Armazenar informações dos contatos e extrair mapeamentos LID <-> PN
        for (const contact of contacts) {
          const contactAny = contact as any;

          // Armazenar nome do contato no cache
          this.storeContactInfo(contactAny);

          // Extrair mapeamentos LID <-> PN
          if (
            contactAny.id &&
            contactAny.phoneNumber &&
            contactAny.id.includes("@lid")
          ) {
            this.storeLidPnMapping(contactAny.id, contactAny.phoneNumber);
          }
          if (contactAny.id && contactAny.lid) {
            this.storeLidPnMapping(contactAny.lid, contactAny.id);
          }
        }

        this.emit("contactsUpsert", instanceId, contacts);
      });

      // contacts.update - Contato atualizado
      socket.ev.on("contacts.update", (updates) => {
        console.log(
          `👤 ${updates.length} contato(s) atualizado(s) para instância ${instanceId}`,
        );

        // Atualizar cache de nomes
        for (const contact of updates) {
          this.storeContactInfo(contact);
        }

        this.emit("contactsUpdate", instanceId, updates);
      });

      // ==================== EVENTOS DE GRUPOS ====================

      // groups.upsert - Entrou em novo grupo
      socket.ev.on("groups.upsert", (groups) => {
        console.log(
          `👥 Entrou em ${groups.length} novo(s) grupo(s) para instância ${instanceId}`,
        );

        // Cachear metadados dos novos grupos
        for (const group of groups) {
          if (group.id) {
            this.cacheGroupMetadata(group.id, group);
          }
        }

        this.emit("groupsUpsert", instanceId, groups);
      });

      // groups.update - Metadados do grupo alterados
      socket.ev.on("groups.update", async (updates) => {
        for (const group of updates) {
          if (group.id) {
            // Buscar metadados completos e armazenar no cache
            try {
              const metadata = await socket.groupMetadata(group.id);
              this.cacheGroupMetadata(group.id, metadata);
              console.log(
                `📋 Metadados do grupo ${group.id} atualizados no cache`,
              );
            } catch (err) {
              console.error(
                `Erro ao obter metadados do grupo ${group.id}:`,
                err,
              );
            }
          }
        }
        this.emit("groupsUpdate", instanceId, updates);
      });

      // group-participants.update - Participantes alterados
      socket.ev.on(
        "group-participants.update",
        async ({ id, participants, action }) => {
          console.log(
            `👥 Atualização de participantes no grupo ${id}: ${action} - ${participants.join(", ")}`,
          );
          // Invalidar cache do grupo para forçar nova busca
          delete this.groupMetadataCache[id];

          this.emit("groupParticipantsUpdate", instanceId, {
            groupId: id,
            participants,
            action, // 'add' | 'remove' | 'promote' | 'demote'
          });
        },
      );

      // ==================== EVENTOS DE BLOCKLIST ====================

      // blocklist.set - Lista de bloqueio definida
      socket.ev.on("blocklist.set", (blocklist) => {
        console.log(
          `🚫 Lista de bloqueio definida para instância ${instanceId}: ${blocklist.blocklist.length} contatos`,
        );
        this.emit("blocklistSet", instanceId, blocklist.blocklist);
      });

      // blocklist.update - Lista de bloqueio atualizada
      socket.ev.on("blocklist.update", (update) => {
        console.log(
          `🚫 Lista de bloqueio atualizada para instância ${instanceId}: ${update.type} - ${update.blocklist.join(", ")}`,
        );
        this.emit("blocklistUpdate", instanceId, {
          action: update.type, // 'add' | 'remove'
          blocklist: update.blocklist,
        });
      });

      // ==================== EVENTOS DE CHAMADAS ====================

      // call - Eventos de chamadas (oferta, aceite, recusa, timeout)
      socket.ev.on("call", (calls) => {
        for (const call of calls) {
          console.log(
            `📞 Chamada ${call.status} de ${call.from} para instância ${instanceId}`,
          );
          this.emit("call", instanceId, {
            id: call.id,
            from: call.from,
            status: call.status,
            isVideo: call.isVideo,
            isGroup: call.isGroup,
          });
        }
      });

      // ==================== EVENTOS DE HISTÓRICO ====================

      // messaging-history.set - Histórico de mensagens sincronizado
      // Este evento é disparado após conectar com sucesso
      // Contém chats, contatos e mensagens antigas
      // Você deve armazenar isso no seu banco de dados
      // Para desabilitar sincronização, use shouldSyncHistoryMessage: () => false na config
      socket.ev.on(
        "messaging-history.set",
        async ({ chats, contacts, messages, syncType }) => {
          console.log(
            `📚 Histórico de mensagens recebido para instância ${instanceId}`,
          );
          console.log(
            `📬 Chats: ${chats?.length || 0}, Contatos: ${contacts?.length || 0}, Mensagens: ${messages?.length || 0}`,
          );
          console.log(`🔄 Tipo de sincronização: ${syncType}`);

          // TODO: Em produção, salvar chats, contacts e messages no banco de dados
          // Manter registro de mensagens para fornecer ao getMessage function

          // Emitir evento de chats recebidos
          if (chats && chats.length > 0) {
            this.emit("chats", instanceId, chats);
          }

          // Processar contatos, armazenar nomes e extrair mapeamentos LID <-> PN
          if (contacts && contacts.length > 0) {
            for (const contact of contacts) {
              const contactAny = contact as any;

              // Armazenar nome do contato no cache
              this.storeContactInfo(contactAny);

              // Extrair mapeamentos LID <-> PN
              if (
                contactAny.id &&
                contactAny.phoneNumber &&
                contactAny.id.includes("@lid")
              ) {
                this.storeLidPnMapping(contactAny.id, contactAny.phoneNumber);
              }
              if (contactAny.id && contactAny.lid) {
                this.storeLidPnMapping(contactAny.lid, contactAny.id);
              }
            }
            console.log(`📇 ${contacts.length} contatos armazenados no cache`);
            this.emit("contacts", instanceId, contacts);
          }

          if (messages && messages.length > 0) {
            // Sinalizar início do sync para o frontend mostrar "Carregando histórico…"
            this.emit("historySyncStarted", instanceId);

            // Agrupar mensagens por conversa (remoteJid) para limitar número de conversas processadas
            const messagesByConversation = new Map<string, typeof messages>();

            for (const msg of messages) {
              if (!msg.message || !msg.key) continue;

              // FILTRO CRÍTICO: Verificar se é grupo ANTES de processar
              // Verificar o remoteJid original primeiro
              const originalRemoteJid = msg.key.remoteJid || "";
              if (originalRemoteJid.includes("@g.us")) {
                continue; // Ignorar grupo
              }

              // Verificar também participant (para mensagens em grupos)
              if (
                msg.key.participant &&
                msg.key.participant.includes("@g.us")
              ) {
                continue; // Ignorar grupo
              }

              // FILTRO CRÍTICO: Verificar status no remoteJid original ANTES de extractBestIdentifier
              // (originalRemoteJid já foi declarado acima)
              // Usar função do Baileys para detectar status de forma mais robusta
              if (
                isJidStatusBroadcast(originalRemoteJid) ||
                originalRemoteJid.includes("status@") ||
                originalRemoteJid.includes("@broadcast") ||
                originalRemoteJid === STORIES_JID
              ) {
                continue; // Ignorar status
              }

              const isFromMe = msg.key.fromMe || false;
              const remoteJid = this.extractBestIdentifier(msg.key, socket);

              // FILTRO: Verificação adicional de status após extractBestIdentifier
              // Usar função do Baileys para detectar status de forma mais robusta
              if (
                !remoteJid ||
                isJidStatusBroadcast(remoteJid) ||
                remoteJid.includes("status@") ||
                remoteJid.includes("@broadcast") ||
                remoteJid === STORIES_JID
              ) {
                continue;
              }

              // FILTRO: Ignorar mensagens de grupo (verificação adicional)
              if (remoteJid.includes("@g.us")) {
                continue;
              }

              // Agrupar por conversa
              if (!messagesByConversation.has(remoteJid)) {
                messagesByConversation.set(remoteJid, []);
              }
              messagesByConversation.get(remoteJid)!.push(msg);
            }

            // Ordenar conversas por última mensagem (mais recente primeiro) e limitar
            const conversationEntries = Array.from(
              messagesByConversation.entries(),
            )
              .map(([remoteJid, msgs]) => {
                // Encontrar mensagem mais recente da conversa
                const latestMsg = msgs.reduce((latest, current) => {
                  const latestTime = Number(latest.messageTimestamp || 0);
                  const currentMsgTime = Number(current.messageTimestamp || 0);
                  return currentMsgTime > latestTime ? current : latest;
                }, msgs[0]);
                return {
                  remoteJid,
                  msgs,
                  latestTimestamp: Number(latestMsg?.messageTimestamp) || 0,
                };
              })
              .sort(
                (a, b) => Number(b.latestTimestamp) - Number(a.latestTimestamp),
              ) // Mais recente primeiro
              .slice(0, this.MAX_HISTORY_CONVERSATIONS); // Limitar número de conversas

            console.log(
              `📊 Processando ${conversationEntries.length} conversas mais recentes de ${messagesByConversation.size} totais`,
            );

            // Montar lotes por conversa e emitir em um único evento (evita milhares de setState no frontend)
            const batches: Array<{
              sessionId: string;
              contactName: string;
              contactJid: string;
              messages: WhatsAppMessage[];
            }> = [];
            let processedMessagesCount = 0;

            for (const { msgs, remoteJid } of conversationEntries) {
              const sessionId = `${instanceId}-${remoteJid}`;
              const contactName = this.extractContactName(remoteJid);
              const conversationMessages: WhatsAppMessage[] = [];

              for (const msg of msgs) {
                if (!msg.message || !msg.key) continue;

                this.storeMessage(instanceId, msg.key, msg.message);
                const isFromMe = msg.key.fromMe || false;
                const mediaInfo = this.extractMediaInfo(msg.message);

                // FILTRO: Ignorar mensagens de protocolo (protocolMessage)
                if (msg.message?.protocolMessage) continue;

                const messageBody = this.extractMessageText(msg.message);
                if (!messageBody || messageBody.trim() === "") continue;
                if (
                  messageBody === "[Mídia ou mensagem não suportada]" ||
                  messageBody.trim() === "[Mídia ou mensagem não suportada]"
                ) continue;

                const message: WhatsAppMessage = {
                  id:
                    msg.key.id ||
                    `${msg.key.remoteJid}-${msg.messageTimestamp || Date.now()}-${Math.random()}`,
                  from: isFromMe ? socket.user?.id || "" : remoteJid,
                  to: isFromMe ? remoteJid : socket.user?.id || "",
                  body: messageBody,
                  timestamp: msg.messageTimestamp
                    ? Number(msg.messageTimestamp) * 1000
                    : Date.now(),
                  isGroup: false,
                  contactName,
                  isFromMe: isFromMe,
                  isHistorical: true,
                  mediaType: mediaInfo?.type,
                  hasMedia: !!mediaInfo,
                };

                conversationMessages.push(message);
                processedMessagesCount++;
              }

              if (conversationMessages.length > 0) {
                batches.push({
                  sessionId,
                  contactName,
                  contactJid: remoteJid,
                  messages: conversationMessages,
                });
              }
            }

            if (batches.length > 0) {
              // Cache completo para reenvio a clientes que conectarem depois
              this.lastHistoryBatchByInstance.set(instanceId, batches);
              // Envio progressivo: lotes de 50 conversas para o frontend atualizar aos poucos
              const CHUNK_SIZE = 50;
              for (let i = 0; i < batches.length; i += CHUNK_SIZE) {
                const chunk = batches.slice(i, i + CHUNK_SIZE);
                this.emit("historyBatch", instanceId, chunk);
              }
            }

            console.log(
              `✅ ${processedMessagesCount} mensagens históricas em ${batches.length} conversas (${messages.length} totais) para instância ${instanceId}`,
            );
          }

          // Emitir evento indicando que a sincronização foi concluída
          this.emit("historySyncComplete", instanceId, {
            chatsCount: chats?.length || 0,
            contactsCount: contacts?.length || 0,
            messagesCount: messages?.length || 0,
            syncType,
          });
        },
      );
    } catch (error) {
      console.error(`Erro ao inicializar socket para ${instanceId}:`, error);
      entry.instance.status = "disconnected";
      this.emit("error", instanceId, error);
    }
  }

  /**
   * Extrai o texto de uma mensagem
   * Suporta: conversation, extendedTextMessage, imageMessage, videoMessage, etc.
   *
   * Formato de mensagens segundo Baileys:
   * - conversation: texto simples
   * - extendedTextMessage: texto com metadados (reply, link preview, group invite)
   *   Status updates também são extendedTextMessage (contém campos de cor/fonte)
   * - imageMessage, videoMessage, etc.: mídia com caption opcional
   */
  private extractMessageText(message: any): string {
    if (!message) return "";

    // Texto simples (proto.IMessage.conversation)
    if (message.conversation) return message.conversation;

    // Texto com metadados (proto.IMessage.extendedTextMessage)
    // Usado quando há reply, link preview, group invite ou status updates
    if (message.extendedTextMessage?.text)
      return message.extendedTextMessage.text;

    // Legendas de mídia
    if (message.imageMessage?.caption) return message.imageMessage.caption;
    if (message.videoMessage?.caption) return message.videoMessage.caption;
    if (message.documentMessage?.caption)
      return message.documentMessage.caption;

    // Mensagens de localização
    if (message.locationMessage) {
      const loc = message.locationMessage;
      return `📍 Localização: ${loc.degreesLatitude}, ${loc.degreesLongitude}`;
    }

    // Contato
    if (message.contactMessage) {
      return `👤 Contato: ${message.contactMessage.displayName}`;
    }

    // Sticker
    if (message.stickerMessage) {
      return "[Sticker]";
    }

    // Áudio
    if (message.audioMessage) {
      const duration = message.audioMessage.seconds || 0;
      return `🎵 Áudio (${duration}s)`;
    }

    // Documento
    if (message.documentMessage) {
      return `📄 Documento: ${message.documentMessage.fileName || "arquivo"}`;
    }

    // Enquete
    if (message.pollCreationMessage) {
      return `📊 Enquete: ${message.pollCreationMessage.name}`;
    }

    // Reação
    if (message.reactionMessage) {
      return `Reação: ${message.reactionMessage.text}`;
    }

    return "[Mídia ou mensagem não suportada]";
  }

  /**
   * Extrai informações de mídia de uma mensagem
   */
  private extractMediaInfo(
    message: any,
  ): { type: MediaType; mimetype?: string } | null {
    if (!message) return null;

    if (message.imageMessage) {
      return { type: "image", mimetype: message.imageMessage.mimetype };
    }
    if (message.videoMessage) {
      return { type: "video", mimetype: message.videoMessage.mimetype };
    }
    if (message.audioMessage) {
      return { type: "audio", mimetype: message.audioMessage.mimetype };
    }
    if (message.documentMessage) {
      return { type: "document", mimetype: message.documentMessage.mimetype };
    }
    if (message.stickerMessage) {
      return { type: "sticker", mimetype: message.stickerMessage.mimetype };
    }

    return null;
  }

  private extractContactName(remoteJid: string): string {
    if (!remoteJid) return "Desconhecido";

    // Primeiro, verificar se temos o nome salvo no cache
    const savedName = this.getContactName(remoteJid);
    if (savedName) {
      return savedName;
    }

    // Remover sufixo @s.whatsapp.net ou @lid
    let number = remoteJid.split("@")[0];

    // Se for LID, tentar obter PN e verificar cache pelo PN
    if (remoteJid.includes("@lid")) {
      const pn = this.getPnFromLid(remoteJid);
      if (pn) {
        // Verificar cache pelo PN também
        const pnName = this.getContactName(pn);
        if (pnName) return pnName;

        number = pn.split("@")[0];
      } else {
        // Sem PN mapeado: exibir "Contato" em vez de "LID: xxx..." para melhor UX
        return "Contato";
      }
    }

    // Formatar número brasileiro se possível
    if (number.length === 13 && number.startsWith("55")) {
      const ddd = number.substring(2, 4);
      const num = number.substring(4);
      return `+55 (${ddd}) ${num.substring(0, 5)}-${num.substring(5)}`;
    }

    // Para outros formatos, apenas retornar com +
    if (number.length >= 10) {
      return `+${number}`;
    }

    return number;
  }

  /**
   * Limpa caches voláteis em memória (não desconecta instâncias WhatsApp).
   * Chamado pelo job noturno antes do restart PM2.
   */
  clearVolatileCaches(): void {
    this.messageCache = {};
    this.groupMetadataCache = {};
    this.profilePictureCache = {};
    this.contactNameCache = {};
    this.lastHistoryBatchByInstance.clear();
  }

  getInstance(instanceId: string): WhatsAppInstance | null {
    const entry = this.instances.get(instanceId);
    return entry ? entry.instance : null;
  }

  getAllInstances(): WhatsAppInstance[] {
    return Array.from(this.instances.values()).map((entry) => entry.instance);
  }

  /**
   * Retorna o último historyBatch da instância (para reenviar a clientes que conectam depois).
   */
  getCachedHistoryBatch(instanceId: string): Array<{ sessionId: string; contactName: string; contactJid: string; messages: WhatsAppMessage[] }> | undefined {
    return this.lastHistoryBatchByInstance.get(instanceId);
  }

  async deleteInstance(instanceId: string): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry) return false;

    if (entry.socket) {
      await entry.socket.logout();
      entry.socket.end(undefined);
    }

    this.instances.delete(instanceId);
    this.lastHistoryBatchByInstance.delete(instanceId);
    this.emit("deleted", instanceId);
    return true;
  }

  /**
   * Envia mensagem de texto para um contato
   * @param instanceId ID da instância
   * @param to JID do destinatário (pode ser PN ou LID)
   * @param message Texto da mensagem
   */
  async sendMessage(
    instanceId: string,
    to: string,
    message: string,
  ): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return false;
    }

    try {
      await entry.socket.sendMessage(to, { text: message });
      return true;
    } catch (error) {
      console.error(`Erro ao enviar mensagem:`, error);
      return false;
    }
  }

  /**
   * Envia mensagem usando relayMessage (formato proto.IMessage)
   * Útil para reenviar mensagens ou criar mensagens complexas
   *
   * O formato proto.IMessage é o mesmo usado pelo WhatsApp Web para armazenar mensagens
   * Você pode enviar mensagens neste formato usando sock.relayMessage()
   */
  async relayMessage(
    instanceId: string,
    to: string,
    message: proto.IMessage,
  ): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return false;
    }

    try {
      await entry.socket.relayMessage(to, message, {});
      return true;
    } catch (error) {
      console.error(`Erro ao relay mensagem:`, error);
      return false;
    }
  }

  /**
   * Histórico inicial: segundo a doc do Baileys, vem automaticamente pelo evento
   * "messaging-history.set" após connection === "open". Não é possível pedir "todo o histórico"
   * via fetchMessageHistory — essa função é por chat e exige oldestMsgKey (mensagem mais antiga do chat).
   * Ref: https://github.com/WhiskeySockets/Baileys README "Query Chat History".
   *
   * Quando chamado sem chatJid: não chama o Baileys (evita erro); retorna true para o cliente
   * receber 200 e parar de retentar. O histórico será entregue via messaging-history.set.
   */
  async fetchMessageHistory(
    instanceId: string,
    count: number = 50,
    chatJid?: string,
    oldestMsgKey?: { remoteJid: string; fromMe: boolean; id: string },
    oldestMsgTimestamp?: number,
  ): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    const hasEntry = !!entry;
    const status = entry?.instance?.status ?? "no-entry";
    const hasSocket = !!entry?.socket;
    if (!entry?.socket || entry.instance.status !== "connected") {
      // #region agent log
      try {
        appendFileSync("/var/www/coach-pro-ai/.cursor/debug-e67c65.log", JSON.stringify({ sessionId: "e67c65", location: "whatsapp-manager.ts:fetchMessageHistory", message: "fetchMessageHistory return false", data: { instanceId, hasEntry, status, hasSocket }, timestamp: Date.now(), hypothesisId: "H2" }) + "\n");
      } catch (_) {}
      // #endregion
      return false;
    }

    // Pedido "global" (sem chat): Baileys não suporta; histórico inicial vem por messaging-history.set
    if (!chatJid || !oldestMsgKey || oldestMsgTimestamp == null) {
      // #region agent log
      try {
        appendFileSync("/var/www/coach-pro-ai/.cursor/debug-e67c65.log", JSON.stringify({ sessionId: "e67c65", location: "whatsapp-manager.ts:fetchMessageHistory:noChat", message: "return true (history via messaging-history.set)", data: { instanceId }, timestamp: Date.now(), hypothesisId: "H2" }) + "\n");
      } catch (_) {}
      // #endregion
      console.log(
        `📜 Histórico inicial da instância ${instanceId} virá via messaging-history.set (Baileys); nenhuma chamada sob demanda necessária.`,
      );
      return true;
    }

    try {
      await (entry.socket as any).fetchMessageHistory(
        Math.min(count, 50),
        oldestMsgKey,
        oldestMsgTimestamp,
      );
      console.log(
        `📜 Solicitado histórico de até ${Math.min(count, 50)} mensagens para chat ${chatJid} (instância ${instanceId})`,
      );
      return true;
    } catch (error) {
      console.error(`Erro ao buscar histórico para chat ${chatJid}:`, error);
      return false;
    }
  }

  /**
   * Aguarda a instância ficar "connected". Não chama fetchMessageHistory sem chat
   * (histórico inicial vem por messaging-history.set). Retorna true quando conectado.
   */
  async fetchMessageHistoryWhenReady(
    instanceId: string,
    _count: number = 50,
    maxWaitMs: number = 10000,
  ): Promise<boolean> {
    const step = 500;
    let waited = 0;
    while (waited < maxWaitMs) {
      const entry = this.instances.get(instanceId);
      if (entry?.socket && entry.instance.status === "connected") {
        return true;
      }
      await new Promise((r) => setTimeout(r, step));
      waited += step;
    }
    return false;
  }

  /**
   * Atualiza mídia de uma mensagem que estava faltando
   * Útil quando a mídia não foi baixada corretamente
   *
   * Use sock.updateMediaMessage() para lidar com mídia faltando
   * Isso é especialmente útil para mensagens de mídia que não foram baixadas corretamente
   */
  async updateMediaMessage(
    instanceId: string,
    message: proto.IWebMessageInfo,
  ): Promise<proto.IWebMessageInfo | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return null;
    }

    // Verificar se a mensagem tem key válida
    if (!message.key) {
      console.error("Mensagem sem key válida");
      return null;
    }

    try {
      const updated = await entry.socket.updateMediaMessage(message as any);
      console.log(`🖼️ Mídia atualizada para mensagem ${message.key?.id}`);
      return updated;
    } catch (error) {
      console.error(`Erro ao atualizar mídia:`, error);
      return null;
    }
  }

  /**
   * Baixa mídia de uma mensagem
   */
  async downloadMedia(
    instanceId: string,
    message: proto.IWebMessageInfo,
  ): Promise<Buffer | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return null;
    }

    // Verificar se a mensagem tem key válida
    if (!message.key) {
      console.error("Mensagem sem key válida");
      return null;
    }

    try {
      const buffer = await downloadMediaMessage(
        message as any,
        "buffer",
        {},
        {
          logger: pino({ level: "silent" }),
          reuploadRequest: entry.socket.updateMediaMessage,
        },
      );
      return buffer as Buffer;
    } catch (error) {
      console.error(`Erro ao baixar mídia:`, error);
      return null;
    }
  }

  /**
   * Obtém o buffer e mimetype de mídia de uma mensagem (áudio, imagem, vídeo, documento, sticker).
   * Usado pela rota GET /api/instances/:instanceId/media
   */
  async getMediaForMessage(
    instanceId: string,
    contactJid: string,
    messageId: string,
    fromMe: boolean,
  ): Promise<{ buffer: Buffer; mimetype: string } | null> {
    const tryJids = this.getMediaLookupJids(contactJid);

    let payload: proto.IMessage | undefined;
    let usedJid = contactJid;
    for (const jid of tryJids) {
      payload = await this.getMessage(instanceId, {
        remoteJid: jid,
        id: messageId,
        fromMe,
      });
      if (payload) {
        usedJid = jid;
        break;
      }
    }
    if (!payload) {
      console.warn(
        `[media] Mensagem não encontrada no cache (getMessage retornou vazio). instanceId=${instanceId} messageId=${messageId} contactJid=${contactJid} fromMe=${fromMe}. JIDs tentados: ${tryJids.join(", ")}`
      );
      return null;
    }

    const payloadAny = payload as Record<string, unknown>;
    let mimetype = "application/octet-stream";

    if (payloadAny?.audioMessage) {
      mimetype = (payloadAny.audioMessage as { mimetype?: string })?.mimetype || "audio/ogg";
    } else if (payloadAny?.imageMessage) {
      mimetype = (payloadAny.imageMessage as { mimetype?: string })?.mimetype || "image/jpeg";
    } else if (payloadAny?.videoMessage) {
      mimetype = (payloadAny.videoMessage as { mimetype?: string })?.mimetype || "video/mp4";
    } else if (payloadAny?.documentMessage) {
      mimetype = (payloadAny.documentMessage as { mimetype?: string })?.mimetype || "application/octet-stream";
    } else if (payloadAny?.stickerMessage) {
      mimetype = (payloadAny.stickerMessage as { mimetype?: string })?.mimetype || "image/webp";
    } else {
      console.warn(`[media] Payload sem mídia conhecida. messageId=${messageId} keys=${Object.keys(payloadAny || {}).join(",")}`);
      return null;
    }

    const fullMsg = {
      key: { remoteJid: usedJid, id: messageId, fromMe },
      message: payload,
    };
    const buffer = await this.downloadMedia(instanceId, fullMsg as proto.IWebMessageInfo);
    if (!buffer) {
      console.warn(`[media] downloadMedia retornou null. instanceId=${instanceId} messageId=${messageId}`);
      return null;
    }

    return { buffer, mimetype };
  }

  /**
   * Retorna candidatos de JID para lookup de mídia (frontend pode enviar com ou sem sufixo :0).
   */
  private getMediaLookupJids(contactJid: string): string[] {
    const jids = [contactJid];
    if (!contactJid || !contactJid.includes("@s.whatsapp.net")) return jids;
    const base = contactJid.split("@")[0];
    if (base.includes(":")) {
      jids.push(base.split(":")[0] + "@s.whatsapp.net");
    } else {
      jids.push(base + ":0@s.whatsapp.net");
    }
    return jids;
  }

  /**
   * Verifica se um número está no WhatsApp
   */
  async isOnWhatsApp(
    instanceId: string,
    phoneNumber: string,
  ): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return false;
    }

    try {
      const results = await entry.socket.onWhatsApp(phoneNumber);
      const result = results?.[0];
      return result?.exists || false;
    } catch (error) {
      console.error(`Erro ao verificar número:`, error);
      return false;
    }
  }

  /**
   * Bloqueia um contato
   */
  async blockContact(instanceId: string, jid: string): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return false;
    }

    try {
      await entry.socket.updateBlockStatus(jid, "block");
      console.log(`🚫 Contato ${jid} bloqueado`);
      return true;
    } catch (error) {
      console.error(`Erro ao bloquear contato:`, error);
      return false;
    }
  }

  /**
   * Desbloqueia um contato
   */
  async unblockContact(instanceId: string, jid: string): Promise<boolean> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return false;
    }

    try {
      await entry.socket.updateBlockStatus(jid, "unblock");
      console.log(`✅ Contato ${jid} desbloqueado`);
      return true;
    } catch (error) {
      console.error(`Erro ao desbloquear contato:`, error);
      return false;
    }
  }

  /**
   * Obtém metadados de um grupo
   */
  async getGroupMetadata(
    instanceId: string,
    groupJid: string,
  ): Promise<any | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return null;
    }

    // Verificar cache primeiro
    const cached = await this.getCachedGroupMetadata(groupJid);
    if (cached) return cached;

    try {
      const metadata = await entry.socket.groupMetadata(groupJid);
      this.cacheGroupMetadata(groupJid, metadata);
      return metadata;
    } catch (error) {
      console.error(`Erro ao obter metadados do grupo:`, error);
      return null;
    }
  }

  /**
   * Obtém a URL da foto de perfil de um contato ou grupo
   * @param instanceId ID da instância
   * @param jid JID do contato ou grupo (pode ser PN, LID ou grupo)
   * @param highRes Se true, busca imagem em alta resolução (mais lento)
   * @returns URL da imagem ou null se não tiver foto
   */
  async getProfilePicture(
    instanceId: string,
    jid: string,
    highRes: boolean = false,
  ): Promise<string | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return null;
    }

    // Verificar cache primeiro
    const cacheKey = `${jid}-${highRes ? "high" : "low"}`;
    const cached = this.profilePictureCache[cacheKey];
    if (cached && Date.now() - cached.timestamp < this.PROFILE_PIC_CACHE_TTL) {
      return cached.url;
    }

    try {
      // 'image' = alta resolução, 'preview' = miniatura (mais rápido)
      const type = highRes ? "image" : "preview";

      const url = await entry.socket.profilePictureUrl(jid, type);

      // Cachear resultado
      this.profilePictureCache[cacheKey] = {
        url: url || null,
        timestamp: Date.now(),
      };

      return url || null;
    } catch (error: any) {
      // 404 = contato sem foto de perfil (normal)
      if (
        error?.output?.statusCode === 404 ||
        error?.message?.includes("item-not-found")
      ) {
        // Cachear como null para não ficar buscando
        this.profilePictureCache[cacheKey] = {
          url: null,
          timestamp: Date.now(),
        };
        return null;
      }
      const statusCode = Number(error?.output?.statusCode || 0);
      const message = String(error?.message || "");
      const isUnauthorized =
        statusCode === 401 ||
        statusCode === 403 ||
        message.includes("not-authorized");
      if (isUnauthorized) {
        // Evita spam no log para contactos sem permissão de avatar.
        this.profilePictureCache[cacheKey] = {
          url: null,
          timestamp: Date.now(),
        };
        return null;
      }
      console.error(
        `Erro ao obter foto de perfil (${jid}): ${message || "erro desconhecido"}`,
      );
      return null;
    }
  }

  /**
   * Obtém fotos de perfil de múltiplos contatos em paralelo
   * @param instanceId ID da instância
   * @param jids Array de JIDs
   * @param highRes Se true, busca imagens em alta resolução
   * @returns Mapa de JID -> URL (ou null se não tiver foto)
   */
  async getProfilePictures(
    instanceId: string,
    jids: string[],
    highRes: boolean = false,
  ): Promise<Map<string, string | null>> {
    const results = new Map<string, string | null>();

    // Buscar em paralelo com limite de concorrência para evitar rate limit
    const batchSize = 5;
    for (let i = 0; i < jids.length; i += batchSize) {
      const batch = jids.slice(i, i + batchSize);
      const promises = batch.map(async (jid) => {
        const url = await this.getProfilePicture(instanceId, jid, highRes);
        return { jid, url };
      });

      const batchResults = await Promise.all(promises);
      for (const { jid, url } of batchResults) {
        results.set(jid, url);
      }
    }

    return results;
  }

  /**
   * Limpa o cache de fotos de perfil
   * Útil para forçar atualização
   */
  clearProfilePictureCache(jid?: string): void {
    if (jid) {
      // Limpar apenas de um contato específico
      delete this.profilePictureCache[`${jid}-high`];
      delete this.profilePictureCache[`${jid}-low`];
    } else {
      // Limpar todo o cache
      this.profilePictureCache = {};
    }
  }

  /**
   * Obtém informações completas de um contato incluindo foto
   * @param instanceId ID da instância
   * @param jid JID do contato
   */
  async getContactInfo(
    instanceId: string,
    jid: string,
  ): Promise<{
    jid: string;
    name: string;
    profilePicture: string | null;
    isOnWhatsApp: boolean;
  } | null> {
    const entry = this.instances.get(instanceId);
    if (!entry?.socket || entry.instance.status !== "connected") {
      return null;
    }

    try {
      // Buscar foto e verificar se está no WhatsApp em paralelo
      const [profilePicture, onWhatsApp] = await Promise.all([
        this.getProfilePicture(instanceId, jid),
        this.isOnWhatsApp(
          instanceId,
          jid.replace("@s.whatsapp.net", "").replace("@lid", ""),
        ),
      ]);

      return {
        jid,
        name: this.extractContactName(jid),
        profilePicture,
        isOnWhatsApp: onWhatsApp,
      };
    } catch (error) {
      console.error(`Erro ao obter info do contato ${jid}:`, error);
      return null;
    }
  }
}

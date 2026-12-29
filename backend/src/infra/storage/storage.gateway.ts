import { createClient, SupabaseClient } from "@supabase/supabase-js";
import ws from "ws";
import { env } from "../../config/env.js";

export class StorageGateway {
  private client: SupabaseClient;

  constructor() {
    this.client = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      realtime: {
        transport: ws as any,
      },
    });
  }

  /**
   * Stub de upload de arquivos para o Supabase Storage.
   */
  async uploadFile(bucket: string, path: string, file: Buffer, contentType: string) {
    const { data, error } = await this.client.storage
      .from(bucket)
      .upload(path, file, {
        contentType,
        upsert: true,
      });

    if (error) {
      throw error;
    }
    return data;
  }

  /** Apaga todos os arquivos de uma pasta. Pasta vazia ou inexistente não é erro. */
  async removeFolder(bucket: string, folder: string) {
    const pasta = this.client.storage.from(bucket);
    for (;;) {
      const { data, error } = await pasta.list(folder, { limit: 100 });
      if (error) throw error;
      if (data.length === 0) return;
      const { data: removidos, error: erroAoRemover } = await pasta.remove(data.map((f) => `${folder}/${f.name}`));
      if (erroAoRemover) throw erroAoRemover;
      // Sem este limite, um arquivo que o servidor não apaga prenderia a rotina para sempre.
      if (removidos.length === 0) throw new Error(`Não foi possível apagar os arquivos de ${bucket}.`);
    }
  }
}

export const storageGateway = new StorageGateway();

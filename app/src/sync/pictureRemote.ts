import { IMAGE_BUCKET } from '@kilma/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PictureRemote, StoredPicture } from './pictureSync';

const PAGE = 1000;
const LINK_SECONDS = 300;
const ALREADY_EXISTS = '409';

/** The signed-in user's pictures in Supabase Storage. Everything fails without a session, so signed out nothing moves. */
export class SupabasePictureRemote implements PictureRemote {
  constructor(private readonly db: SupabaseClient) {}

  async upload(file: string, data: ArrayBuffer): Promise<void> {
    const path = `${await this.folder()}/${file}`;
    // Only the phone's own pictures are uploaded, and those are always JPEG.
    const { error } = await this.bucket().upload(path, data, { contentType: 'image/jpeg' });
    if (error && (error as { statusCode?: string }).statusCode !== ALREADY_EXISTS) throw error;
  }

  async signedUrl(file: string): Promise<string> {
    const { data, error } = await this.bucket().createSignedUrl(`${await this.folder()}/${file}`, LINK_SECONDS);
    if (error) throw error;
    return data.signedUrl;
  }

  async list(): Promise<StoredPicture[]> {
    const folder = await this.folder();
    const pictures: StoredPicture[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await this.bucket().list(folder, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw error;
      // An unknown date counts as new, so cleanup leaves the file alone.
      pictures.push(...data.map((f) => ({ file: f.name, savedAt: f.created_at ? new Date(f.created_at) : new Date() })));
      if (data.length < PAGE) return pictures;
    }
  }

  async delete(files: string[]): Promise<void> {
    const folder = await this.folder();
    const { error } = await this.bucket().remove(files.map((f) => `${folder}/${f}`));
    if (error) throw error;
  }

  async inUse(): Promise<string[]> {
    const files: string[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db.from('cards').select('image_file').neq('image_file', '')
        .order('id').range(from, from + PAGE - 1);
      if (error) throw error;
      files.push(...data.map((r) => r.image_file as string));
      if (data.length < PAGE) return files;
    }
  }

  private bucket() {
    return this.db.storage.from(IMAGE_BUCKET);
  }

  private async folder(): Promise<string> {
    const { data } = await this.db.auth.getSession();
    if (!data.session) throw new Error('Not signed in');
    return data.session.user.id;
  }
}

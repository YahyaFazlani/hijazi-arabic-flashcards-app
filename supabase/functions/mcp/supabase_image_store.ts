import type { SupabaseClient } from '@supabase/supabase-js';
import { IMAGE_BUCKET } from '@kilma/core';
import type { DownloadedImage } from './image_download.ts';
import type { ImageStore } from './repository.ts';

/** Saves pictures in the owner's folder of the private bucket. */
export class SupabaseImageStore implements ImageStore {
  constructor(private readonly db: SupabaseClient, private readonly userId: string) {}

  async save(file: string, image: DownloadedImage): Promise<void> {
    const { error } = await this.db.storage.from(IMAGE_BUCKET)
      .upload(`${this.userId}/${file}`, image.bytes, { contentType: image.mimeType });
    if (error) throw new Error(error.message);
  }
}

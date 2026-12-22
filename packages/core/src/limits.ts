/** Longest memory cue. The card has a fixed size, so a longer one wouldn't fit under the answer. */
export const MEMORY_CUE_MAX = 160;
/** Biggest picture storage accepts. The bucket enforces the same limit. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Private storage bucket; files live at `<user id>/<Card.imageFile>`. */
export const IMAGE_BUCKET = 'card-images';

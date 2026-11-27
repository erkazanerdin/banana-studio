/** Best-effort cleanup for temporary JPEGs prepared for Instagram publishing. */
export async function cleanupPreparedImage(db: any, jobId: string) {
  try {
    const { error } = await db.storage.from('media').remove([`meta-publish/${jobId}.jpg`]);
    if (error) console.error('Prepared Instagram media cleanup failed.');
  } catch {
    console.error('Prepared Instagram media cleanup failed.');
  }
}

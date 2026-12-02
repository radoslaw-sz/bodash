export async function register() {
  // The Edge runtime has neither the database driver nor the file system.
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { startup } = await import("./lib/startup")
  await startup()
}

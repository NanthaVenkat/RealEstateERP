/** Make Prisma results safe to pass to Client Components (Decimal → string, Date → ISO string). */
export function plain<T>(v: T): Record<string, unknown> {
  return JSON.parse(JSON.stringify(v));
}

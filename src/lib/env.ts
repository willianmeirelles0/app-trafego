function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  get metaSystemUserToken() {
    return required("META_SYSTEM_USER_TOKEN");
  },
  get metaBusinessId() {
    return required("META_BUSINESS_ID");
  },
  get metaApiVersion() {
    return process.env.META_API_VERSION ?? "v21.0";
  },
  get cronSecret() {
    return process.env.CRON_SECRET ?? "";
  },
};

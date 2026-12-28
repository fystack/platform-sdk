enum Environment {
  Local = 'local',
  Sandbox = 'sandbox',
  Production = 'production'
}

// Define the API routes structure
export interface APIEndpoints {
  signTransaction: (walletId: string) => string
  requestSign: (walletId: string) => string
  getSignStatus: (walletId: string, transactionId: string) => string
  getTransactionStatus: (walletId: string, transactionId: string) => string
  getWalletDetail: (walletId?: string) => string
  getWallets: (workspaceId: string) => string
  createWallet: () => string
  createCheckout: () => string
  getCheckout: (checkoutId: string) => string
  createCheckoutPayment: (checkoutId: string) => string
  getCheckoutPayment: (paymentId: string) => string
  getWalletCreationStatus: (walletId: string) => string
  getWalletAssets: (walletId: string) => string
  addAssetToWallet: (walletId: string, assetId: string) => string
  getDepositAddress: (walletId: string, addressType: string) => string
  getDepositAddressByAssetId: (walletId: string, assetId: string) => string
  rescanTransaction: () => string
  requestWithdrawal: (walletId: string) => string
  getWithdrawalStatus: (walletId: string, withdrawalId: string) => string
  getWebhookPublicKey: (workspaceId: string) => string
  createSweepTask: (workspaceId: string) => string
}

const getBaseURL = (env: Environment): string => {
  switch (env) {
    case Environment.Local:
      return 'http://localhost:8150'
    case Environment.Sandbox:
      return 'https://api.enterprise-sandbox.fystack.io'
    case Environment.Production:
      return 'https://api.fystack.io'
    default:
      throw new Error(`Invalid environment: "${env}"`)
  }
}

export interface APIConfig {
  baseURL: string
  endpoints: APIEndpoints
}

function validateDomain(domain: string): void {
  const domainPattern = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/
  if (!domainPattern.test(domain)) {
    throw new Error(`Invalid domain: "${domain}". Expected a valid domain like "api.example.com"`)
  }
}

const createAPI = (env?: Environment, domain?: string): APIConfig => {
  let baseURL: string
  if (domain) {
    validateDomain(domain)
    baseURL = `https://${domain}/api/v1`
  } else if (env) {
    baseURL = `${getBaseURL(env)}/api/v1`
  } else {
    baseURL = `${getBaseURL(Environment.Production)}/api/v1`
  }

  const withBaseURL = (path: string) => `${baseURL}${path}`
  const e = encodeURIComponent

  return {
    baseURL,
    endpoints: {
      signTransaction: (walletId: string) =>
        withBaseURL(`/web3/transaction/${e(walletId)}/signRaw`),
      getWalletDetail: (walletId?: string) =>
        walletId
          ? withBaseURL(`/web3/wallet-detail/${e(walletId)}`)
          : withBaseURL('/web3/wallet-detail'),
      getWallets: (workspaceId: string) => withBaseURL(`/workspaces/${e(workspaceId)}/wallets`),
      createWallet: () => withBaseURL('/wallets'),
      createCheckout: () => withBaseURL('/checkouts'),
      getCheckout: (checkoutId: string) => withBaseURL(`/checkouts/${e(checkoutId)}`),
      createCheckoutPayment: (checkoutId: string) =>
        withBaseURL(`/checkouts/${e(checkoutId)}/payment`),
      getCheckoutPayment: (paymentId: string) => withBaseURL(`/checkouts/payment/${e(paymentId)}`),

      // New endpoints for signing and transaction status
      requestSign: (walletId: string) => withBaseURL(`/web3/${e(walletId)}/sign`),
      getSignStatus: (walletId: string, transactionId: string) =>
        withBaseURL(`/web3/${e(walletId)}/sign/${e(transactionId)}`),
      getTransactionStatus: (walletId: string, transactionId: string) =>
        withBaseURL(`/web3/transaction/${e(walletId)}/${e(transactionId)}`),
      getWalletCreationStatus: (walletId: string) =>
        withBaseURL(`/wallets/creation-status/${e(walletId)}`),
      getWalletAssets: (walletId: string) => withBaseURL(`/wallets/${e(walletId)}/assets`),
      addAssetToWallet: (walletId: string, assetId: string) =>
        withBaseURL(`/wallets/${e(walletId)}/asset/${e(assetId)}`),
      getDepositAddress: (walletId: string, addressType: string) =>
        withBaseURL(`/wallets/${e(walletId)}/deposit-address?address_type=${e(addressType)}`),
      getDepositAddressByAssetId: (walletId: string, assetId: string) =>
        withBaseURL(`/wallets/${e(walletId)}/deposit-address?asset_id=${e(assetId)}`),
      rescanTransaction: () => withBaseURL('/networks/rescan-transaction'),
      requestWithdrawal: (walletId: string) =>
        withBaseURL(`/wallets/${e(walletId)}/request-withdrawal`),
      getWithdrawalStatus: (walletId: string, withdrawalId: string) =>
        withBaseURL(`/wallets/${e(walletId)}/withdrawals/${e(withdrawalId)}`),
      getWebhookPublicKey: (workspaceId: string) =>
        withBaseURL(`/workspaces/${e(workspaceId)}/webhook-verification-key`),
      createSweepTask: (workspaceId: string) =>
        withBaseURL(`/workspaces/${e(workspaceId)}/automation/sweep-task`)
    }
  }
}

export { Environment, createAPI }

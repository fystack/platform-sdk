import { APIService, WalletDetail } from './api'
import {
  APICredentials,
  RequestOptions,
  TransactionStatusResponse,
  TransactionError
} from './types'
import { Environment } from './config'
import { StatusPoller, StatusPollerOptions } from './utils/statusPoller'
import { Transaction, PublicKey, VersionedTransaction } from '@solana/web3.js'
import bs58 from 'bs58'
import { Buffer } from 'buffer'
import { AddressType, TxStatus } from './enum'

/**
 * Signs Solana transactions and messages with a Fystack wallet.
 *
 * Current Apex deployments reject Solana raw transactions on signRaw and do not
 * accept solana_signMessage on the sign endpoint. This signer is kept for
 * deployments that enable the legacy contract; use wallet withdrawals otherwise.
 */
export class SolanaSigner {
  private address!: string
  private APIService: APIService
  private APIKey: string
  private walletDetail: WalletDetail
  private pollerOptions?: StatusPollerOptions
  private APICredentials!: APICredentials

  constructor(
    credentials: APICredentials,
    environment: Environment,
    pollerOptions?: StatusPollerOptions,
    domain?: string
  ) {
    this.APICredentials = credentials
    this.APIKey = credentials.apiKey
    this.APIService = new APIService(credentials, environment, domain)
    this.pollerOptions = pollerOptions
  }

  setWallet(walletId: string): void {
    if (!walletId || walletId.trim() === '') {
      throw new Error('Invalid wallet ID provided')
    }
    // Set walletId in walletDetail with default values for required properties
    this.walletDetail = {
      WalletID: walletId,
      APIKey: '',
      Name: '',
      AddressType: '',
      Address: ''
      // Other fields will be populated when getAddress is called
    }
    // Reset address cache since we're changing wallets
    this.address = ''
  }

  async getAddress(): Promise<string> {
    if (this.address) {
      return this.address
    }

    if (
      !this.APICredentials.apiKey &&
      !this.APICredentials.apiSecret &&
      !this.walletDetail?.WalletID
    ) {
      throw new Error('Wallet detail not found, use setWallet(walletId) to set wallet first!')
    }

    const detail: WalletDetail = await this.APIService.getWalletDetail(
      AddressType.Solana,
      this.walletDetail?.WalletID
    )

    this.walletDetail = detail
    if (detail?.Address) {
      // cache the address
      this.address = detail.Address
    }

    if (!this.address) {
      throw new Error('Address not found')
    }

    return this.address
  }

  private async waitForTransactionStatus(transactionId: string): Promise<string> {
    const poller = new StatusPoller(this.pollerOptions)
    // Poll for transaction status using signaturePoller
    const result = await poller.poll<TransactionStatusResponse>(
      // Polling function
      () => this.APIService.getTransactionStatus(this.walletDetail.WalletID, transactionId),
      // Success condition
      (result) =>
        (result.status === TxStatus.Confirmed || result.status === TxStatus.Completed) &&
        !!result.hash,
      // Error condition
      (result) => {
        if (result.status === TxStatus.Failed) {
          throw new TransactionError(
            result.failed_reason || 'Transaction failed',
            'TRANSACTION_FAILED',
            result.transaction_id
          )
        }
        if (result.status === TxStatus.Rejected) {
          throw new TransactionError(
            'Transaction rejected',
            'TRANSACTION_REJECTED',
            result.transaction_id
          )
        }
        return false
      }
    )

    if (!result.hash) {
      throw new TransactionError(
        'Transaction hash not found in successful response',
        'TRANSACTION_HASH_MISSING',
        result.transaction_id
      )
    }

    return result.hash
  }

  /**
   * Signs a Solana transaction
   * @param transaction Base64 encoded serialized transaction
   * @returns Signature as a base58 encoded string
   */
  async signTransaction(transaction: string, options?: RequestOptions): Promise<string> {
    if (!this.address) {
      await this.getAddress()
    }

    const data = {
      data: transaction,
      from: this.address
    }

    // Call the signRaw API similar to EtherSigner
    const response = await this.APIService.signTransaction(
      this.walletDetail.WalletID,
      {
        ...data,
        meta: {
          tx_method: 'solana_signTransaction'
        },
        chainId: '1399811149'
      },
      options
    )

    // Wait for the signature
    return this.waitForTransactionStatus(response.transaction_id)
  }

  /**
   * Signs a Solana message
   * @param message The message to sign (string or Uint8Array)
   * @returns Signature as a base58 encoded string
   */
  async signMessage(message: string | Uint8Array, options?: RequestOptions): Promise<string> {
    if (!this.address) {
      await this.getAddress()
    }

    const messageStr =
      typeof message === 'string' ? message : Buffer.from(message).toString('base64')

    const response = await this.APIService.requestSign(
      this.walletDetail.WalletID,
      {
        method: 'solana_signMessage',
        message: messageStr,
        chain_id: 0 // Not used for Solana but required by API
      },
      options
    )

    return this.waitForTransactionStatus(response.transaction_id)
  }

  /**
   * Signs and sends a Solana transaction
   * @param transaction Base64 encoded serialized transaction
   * @returns Transaction signature
   */
  async signAndSendTransaction(transaction: string, options?: RequestOptions): Promise<string> {
    if (!this.address) {
      await this.getAddress()
    }

    const data = {
      transaction,
      from: this.address,
      method: 'solana_signAndSendTransaction'
    }

    const response = await this.APIService.signTransaction(
      this.walletDetail.WalletID,
      data,
      options
    )
    return this.waitForTransactionStatus(response.transaction_id)
  }

  /**
   * Signs multiple Solana transactions
   * @param transactions Array of base64 encoded serialized transactions
   * @param options An idempotency key is allowed only for a single transaction,
   *   because Apex would replay the first response for every later request with the same key
   * @returns Array of signed base64 encoded transactions
   */
  async signAllTransactions(
    transactions: string[],
    options?: RequestOptions
  ): Promise<{ transactions: string[] }> {
    if (options?.idempotencyKey && transactions.length > 1) {
      throw new Error('idempotencyKey cannot be shared by multiple transactions')
    }

    if (!this.address) {
      await this.getAddress()
    }

    // We need to get the signatures and then incorporate them into the transactions
    const signaturePromises = transactions.map(async (transaction) => {
      // Get the signature
      const signature = await this.signTransaction(transaction, options)

      // Here you would need to incorporate the signature into the transaction
      // This is a placeholder - you'll need to implement actual signature incorporation
      // based on your Solana transaction structure
      const signedTransaction = await this.incorporateSignatureIntoTransaction(
        transaction,
        signature
      )
      return signedTransaction
    })

    // Wait for all transactions to be signed in parallel
    const signedTransactions = await Promise.all(signaturePromises)
    return { transactions: signedTransactions }
  }

  private async incorporateSignatureIntoTransaction(
    transaction: string,
    signature: string
  ): Promise<string> {
    // Decode base64 transaction to buffer
    const transactionBuffer = Buffer.from(transaction, 'base64')

    try {
      // First try with legacy transaction format
      const tx = Transaction.from(transactionBuffer)

      // Decode the base58 signature
      const signatureBuffer = bs58.decode(signature)

      // Add the signature to the transaction
      tx.addSignature(new PublicKey(this.address), Buffer.from(signatureBuffer))

      // Serialize and encode back to base64
      return Buffer.from(await tx.serialize()).toString('base64')
    } catch (error) {
      if (error.message.includes('Versioned messages')) {
        // Deserialize as a versioned transaction
        const versionedTx = VersionedTransaction.deserialize(transactionBuffer)

        // Add the signature (convert from base58) at this wallet's signer index
        const signatureBuffer = bs58.decode(signature)
        const signerKeys = versionedTx.message.staticAccountKeys.slice(
          0,
          versionedTx.message.header.numRequiredSignatures
        )
        const signerIndex = signerKeys.findIndex((key) => key.equals(new PublicKey(this.address)))
        if (signerIndex < 0) {
          throw new Error('Wallet is not a required signer of the transaction')
        }
        versionedTx.signatures[signerIndex] = Buffer.from(signatureBuffer)

        // Serialize and encode back to base64
        return Buffer.from(await versionedTx.serialize()).toString('base64')
      }
      // If it's another type of error, rethrow it
      throw error
    }
  }
}

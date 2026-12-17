/**
 * Persistent OAuth session and static model selection for one subscription provider.
 * @module dsh-coding-subscription-oauth/oauth-session
 */
import type { Api, AuthInteraction, Credential, Model, MutableModels, OAuthCredential, Provider } from "@earendil-works/pi-ai";
import type { OAuthProviderDefinition } from "./oauth-providers.js";
import { type LoginPersistOptions, OAuthCredentialFileStore } from "./store.js";
export declare function oauthModelsCachePath(basename: string, dshHome?: string): string;
export interface OAuthProviderStatus {
    authenticated: boolean;
    expiresAt?: number;
}
export declare class OAuthProviderSession {
    readonly definition: OAuthProviderDefinition;
    readonly store: OAuthCredentialFileStore;
    readonly models: MutableModels;
    private readonly catalog;
    private readonly cacheFile;
    private selectedIds;
    private readonly cacheQueue;
    constructor(definition: OAuthProviderDefinition, onCatalogChange?: () => void, store?: OAuthCredentialFileStore, cacheFile?: string);
    private onCatalogChange;
    availableModels(): Model<Api>[];
    selectedModelIds(): string[] | undefined;
    visibleModels(): Model<Api>[];
    provider(): Provider;
    loadCachedModels(): Promise<void>;
    setSelectedModels(ids: readonly string[] | undefined): Promise<void>;
    status(): Promise<OAuthProviderStatus>;
    login(interaction: AuthInteraction, persist?: LoginPersistOptions): Promise<Credential>;
    resolveAccessToken(): Promise<string | undefined>;
    /**
     * Backdate the stored token's expiry so the next `getAuth()` refreshes.
     * Called after an upstream 401 rejected a locally-valid token.
     */
    invalidateAccessToken(): Promise<void>;
    /** Refresh host discovery after an account switch/remove without a full logout. */
    notifyCredentialChange(): void;
    storedCredential(): Promise<OAuthCredential | undefined>;
    /** Token-free list of stored accounts, active first being the caller's choice. */
    accountIds(): Promise<{
        id: string;
        active: boolean;
    }[]>;
    /**
     * Access token of one stored account, refreshed through the provider's own
     * OAuth refresh when it expires soon. The refresh runs under the credential
     * file lock and writes back to that account only, so it never changes the
     * active account and never races the active account's own refresh.
     */
    resolveAccountAccessToken(accountId: string): Promise<string | undefined>;
    /** Backdate one account's expiry so its next resolve refreshes (after an upstream 401). */
    invalidateAccountAccessToken(accountId: string): Promise<void>;
    private readonly accountModels;
    private modelsForAccount;
    logout(): Promise<void>;
    private writeCache;
}
//# sourceMappingURL=oauth-session.d.ts.map
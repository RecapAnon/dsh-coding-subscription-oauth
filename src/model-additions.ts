/**
 * Modele ajoutes a la main au catalogue des abonnements.
 * @module dsh-coding-subscription-oauth/model-additions
 *
 * ---------------------------------------------------------------------------
 *  A L'ATTENTION DE L'IA QUI METTRA CE DEPOT A JOUR
 * ---------------------------------------------------------------------------
 *
 *  POURQUOI CE FICHIER EXISTE
 *  Le catalogue de modeles vient de `@earendil-works/pi-ai`, qui le stocke en
 *  JSON statique et ne le met a jour qu'a ses propres publications. Un modele
 *  sorti chez OpenAI ou Anthropic n'est donc visible ici qu'apres une nouvelle
 *  version de pi-ai. Ce fichier permet de le rendre disponible TOUT DE SUITE,
 *  sans attendre pi-ai.
 *
 *  COMMENT AJOUTER UN MODELE
 *  1. Ajoutez une entree dans le tableau du bon fournisseur, ci-dessous.
 *  2. Utilisez `extends` pour heriter d'un modele connu de la meme famille :
 *     toutes ses caracteristiques (fenetre de contexte, tokens max, niveaux de
 *     raisonnement, compatibilite, limites d'image, cout) sont recopiees, et
 *     vous ne precisez que ce qui change.
 *  3. Lancez `node $pnpm run typecheck`, puis `test`, puis `release:build`.
 *  4. Commitez et poussez. L'utilisateur reinstalle avec son script.
 *
 *  EXEMPLE — un nouveau modele Codex identique a `gpt-6-sol` :
 *
 *      { id: "gpt-6.1-sol", name: "GPT-6.1 Sol", extends: "gpt-6-sol" }
 *
 *  EXEMPLE — un modele qui change aussi sa fenetre de contexte :
 *
 *      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5",
 *        extends: "claude-sonnet-5", contextWindow: 2_000_000 }
 *
 *  POINTS DE VIGILANCE
 *  - `extends` doit nommer un modele EXISTANT du meme fournisseur. S'il est
 *    introuvable, l'entree est ignoree (et le test le signale).
 *  - Pour un modele sans equivalent connu, omettez `extends` et fournissez
 *    l'entree complete (`api`, `provider`, `baseUrl`, `reasoning`, `input`,
 *    `cost`, `contextWindow`, `maxTokens`). Recopiez celle d'un modele voisin.
 *  - Une entree dont l'`id` existe deja REMPLACE celle du catalogue pi-ai.
 *    C'est le moyen de corriger une metadonnee erronee.
 *  - Verifiez les valeurs a la source officielle. Ne devinez pas une fenetre de
 *    contexte ni un niveau de raisonnement : une valeur fausse produit des
 *    erreurs de requete difficiles a diagnostiquer.
 *  - Apres un `pnpm add` qui remonte pi-ai, re-verifiez si ces entrees sont
 *    devenues inutiles : pi-ai les fournit peut-etre desormais nativement.
 */

import type { Api, Model, Provider } from "@earendil-works/pi-ai";

/** Identifiants pi-ai des fournisseurs. Ne pas modifier. */
export const MODEL_ADDITION_PROVIDERS = Object.freeze({
	codex: "openai-codex",
	claude: "anthropic",
	kimi: "kimi-coding",
});

/**
 * Une entree d'ajout. `id` est requis ; tous les autres champs de `Model` sont
 * optionnels et ne servent qu'a surcharger l'heritage.
 */
export interface ModelAddition extends Partial<Model<Api>> {
	readonly id: string;
	/** Id d'un modele existant dont heriter. Absent = entree complete requise. */
	readonly extends?: string;
}

/**
 * Les modeles ajoutes, par identifiant pi-ai de fournisseur.
 *
 * AJOUTEZ VOS ENTREES ICI. Un tableau vide est sans effet : le catalogue pi-ai
 * est alors utilise tel quel, a l'identique.
 *
 * Volontairement non gele : le test de cablage remplace une entree le temps
 * d'une assertion, puis la restaure.
 */
export const MODEL_ADDITIONS: Record<string, readonly ModelAddition[]> = {
	[MODEL_ADDITION_PROVIDERS.codex]: [
		{
			id: "gpt-6.1-terra",
			name: "GPT-6.1 Terra",
			extends: "gpt-5.6-terra",
			// https://developers.openai.com/api/docs/models/gpt-6.1-terra
			// Limites API publiees ; limites d'image conservatrices heritees.
			contextWindow: 1_050_000,
			maxTokens: 128_000,
			cost: {
				input: 1,
				output: 5,
				cacheRead: 0.05,
				cacheWrite: 1.25,
				tiers: [{ inputTokensAbove: 272_000, input: 2, output: 7.5, cacheRead: 0.1, cacheWrite: 2.5 }],
			},
			thinkingLevelMap: {
				off: "none",
				minimal: "low",
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
		{
			id: "gpt-6.1-sol",
			name: "GPT-6.1 Sol",
			extends: "gpt-6-sol",
			/**
			 * OpenAI documente explicitement, pour ce modele precis, que « none »
			 * et « minimal » ne sont PAS supportes, alors que le catalogue pi-ai
			 * de `gpt-6-sol` mappe `off` vers « none ». Envoyer « none » a ce
			 * slug risquerait un 400.
			 *
			 * `off: null` signifie « propose, mais n'envoie rien » : c'est la
			 * convention deja utilisee dans ce depot pour un modele incapable de
			 * desactiver son raisonnement (voir `grokBuildReasoningMap`). Le
			 * modele retombe alors sur son effort par defaut (medium), sans
			 * qu'aucune requete ne puisse echouer.
			 *
			 * `minimal` reste mappe vers « low », qui est supporte.
			 *
			 * FENETRE DE CONTEXTE — le backend Codex OAuth annonce maintenant
			 * 418 000 pour ce slug. Ne pas heriter des 272 000 de `gpt-6-sol` :
			 * une session deja plus longue depasserait sinon la limite declaree
			 * lors d'un changement de modele.
			 *
			 * Tarifs : herites, et ils correspondent EXACTEMENT a la grille
			 * publiee pour gpt-6.1-sol (entree 2 $, sortie 10 $, ecriture de
			 * cache 2,5 $ par million ; palier a 272 000 tokens doubles).
			 */
			contextWindow: 418_000,
			thinkingLevelMap: {
				off: null,
				minimal: "low",
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
		{
			id: "gpt-6.2-astra",
			name: "GPT-6.2 Astra",
			extends: "gpt-6-astra",
			/**
			 * Sources officielles :
			 * https://openai.com/index/introducing-gpt-6-2-astra-sol/
			 * https://developers.openai.com/api/docs/models/gpt-6.2-astra
			 *
			 * FENETRE DE CONTEXTE ET SORTIE — surchargees avec les limites API
			 * publiees (1 050 000 de contexte, dont 922 000 max en entree ;
			 * 128 000 en sortie), comme pour `gpt-6.1-terra`. `gpt-6-astra`
			 * herite des 272 000 de pi-ai. Le backend Codex OAuth peut annoncer
			 * moins (cf. `gpt-6.1-sol`) : a corriger ici s'il le fait.
			 *
			 * TARIFS — surcharges. 8 $ en entree, 0,40 $ en lecture de cache,
			 * 10 $ en ecriture de cache (retention 30 min) et 40 $ en sortie par
			 * million (GPT-6 Astra : 10 / 1 / 12,5 / 50). Au-dela de 272 000
			 * tokens d'entree, entree et cache doublent et la sortie passe a
			 * x1,5 pour toute la requete. L'ecriture de cache 12 h, le Batch, le
			 * mode rapide et Ultrafast ne sont pas representes par pi-ai.
			 * Estimation API uniquement, pas une facturation de l'abonnement OAuth.
			 *
			 * NIVEAUX DE RAISONNEMENT — fixes ici. La fiche indique que l'API
			 * rejette l'effort « none » : `off` vaut donc `null` (propose, rien
			 * n'est envoye), comme pour `gpt-6.1-sol`. Table identique a celle de
			 * `gpt-6-astra`, recopiee pour ne pas deriver avec le catalogue.
			 *
			 * Entrees texte + image, compat, limites d'image et cache de prompt
			 * sont herites de `gpt-6-astra` (valeurs conservatrices, non
			 * revendiquees comme maximales).
			 */
			contextWindow: 1_050_000,
			maxTokens: 128_000,
			cost: {
				input: 8,
				output: 40,
				cacheRead: 0.4,
				cacheWrite: 10,
				tiers: [{ inputTokensAbove: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite: 20 }],
			},
			thinkingLevelMap: {
				off: null,
				minimal: "low",
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
		{
			id: "gpt-6.2-sol",
			name: "GPT-6.2 Sol",
			extends: "gpt-6-sol",
			/**
			 * Sources officielles :
			 * https://openai.com/index/introducing-gpt-6-2-astra-sol/
			 * https://developers.openai.com/api/docs/models/gpt-6.2-sol
			 *
			 * Herite du modele pi-ai `gpt-6-sol` plutot que de l'ajout
			 * `gpt-6.1-sol`, pour ne pas dependre d'une autre surcharge locale.
			 *
			 * FENETRE DE CONTEXTE ET SORTIE — surchargees avec les limites API
			 * publiees (1 050 000 de contexte, dont 922 000 max en entree ;
			 * 128 000 en sortie). Meme reserve que pour `gpt-6.2-astra` sur ce
			 * qu'annonce le backend Codex OAuth.
			 *
			 * TARIFS — surcharges. 2 $ en entree, 0,10 $ en lecture de cache,
			 * 2,50 $ en ecriture de cache (retention 30 min) et 10 $ en sortie par
			 * million ; `gpt-6-sol` declare 0,20 $ en lecture de cache. Palier
			 * au-dela de 272 000 tokens : entree et cache doubles, sortie x1,5.
			 * Ecriture 12 h, Batch, mode rapide et Ultrafast non representes.
			 * Estimation API uniquement, pas une facturation de l'abonnement OAuth.
			 *
			 * NIVEAUX DE RAISONNEMENT — surcharges. La fiche indique que l'API
			 * rejette « none », alors que `gpt-6-sol` mappe `off` vers « none » :
			 * `off` vaut donc `null`, comme pour `gpt-6.1-sol`.
			 *
			 * Entrees texte + image, compat, limites d'image et cache de prompt
			 * sont herites de `gpt-6-sol`.
			 */
			contextWindow: 1_050_000,
			maxTokens: 128_000,
			cost: {
				input: 2,
				output: 10,
				cacheRead: 0.1,
				cacheWrite: 2.5,
				tiers: [{ inputTokensAbove: 272_000, input: 4, output: 15, cacheRead: 0.2, cacheWrite: 5 }],
			},
			thinkingLevelMap: {
				off: null,
				minimal: "low",
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
		{
			id: "gpt-6.3-astra",
			name: "GPT-6.3 Astra",
			extends: "gpt-6-astra",
			/**
			 * Source officielle :
			 * https://developers.openai.com/api/docs/models/gpt-6.3-astra
			 *
			 * Herite du modele pi-ai `gpt-6-astra` plutot que de l'ajout
			 * `gpt-6.2-astra`, pour ne pas dependre d'une autre surcharge locale.
			 *
			 * FENETRE DE CONTEXTE ET SORTIE — surchargees avec les limites API
			 * publiees (1 050 000 de contexte, dont 922 000 max en entree ;
			 * 128 000 en sortie). Meme reserve que pour `gpt-6.2-astra` sur ce
			 * qu'annonce le backend Codex OAuth.
			 *
			 * TARIFS — surcharges, identiques a la grille publiee de
			 * `gpt-6.2-astra` : 8 $ en entree, 0,40 $ en lecture de cache, 10 $ en
			 * ecriture de cache (retention 30 min) et 40 $ en sortie par million.
			 * Au-dela de 272 000 tokens d'entree, toute la requete passe a 16 $ /
			 * 0,80 $ / 20 $ / 60 $. L'ecriture de cache 12 h (20 $, 40 $ en long
			 * contexte), le Batch et le mode rapide (x2) ne sont pas representes
			 * par pi-ai ; Ultrafast n'est pas supporte par ce modele.
			 * Estimation API uniquement, pas une facturation de l'abonnement OAuth.
			 *
			 * NIVEAUX DE RAISONNEMENT — fixes ici. La fiche n'admet que low,
			 * medium, high, xhigh et max : `off` vaut donc `null` (propose, rien
			 * n'est envoye), comme pour `gpt-6.2-astra`. Le « persistent
			 * reasoning » (effort omis) n'est pas represente.
			 *
			 * ENTREES — la fiche annonce texte, image ET audio ; le type pi-ai
			 * `input` ne connait que texte et image, donc l'entree audio n'est
			 * pas exposee. Compat, limites d'image et cache de prompt sont
			 * herites de `gpt-6-astra` (valeurs conservatrices, non revendiquees
			 * comme maximales).
			 */
			contextWindow: 1_050_000,
			maxTokens: 128_000,
			cost: {
				input: 8,
				output: 40,
				cacheRead: 0.4,
				cacheWrite: 10,
				tiers: [{ inputTokensAbove: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite: 20 }],
			},
			thinkingLevelMap: {
				off: null,
				minimal: "low",
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
	],
	[MODEL_ADDITION_PROVIDERS.claude]: [
		{
			id: "claude-sonnet-5-5",
			name: "Claude Sonnet 5.5",
			extends: "claude-sonnet-5",
			/**
			 * FENETRE DE CONTEXTE ET SORTIE — heritees, et VERIFIEES.
			 * La fiche modele officielle (Amazon Bedrock, modele lance le
			 * 2026-09-28) annonce exactement 1M de contexte et 128K de sortie,
			 * soit les valeurs que pi-ai declare deja pour `claude-sonnet-5`.
			 * Entrees texte + image : identiques. Rien a surcharger.
			 *
			 * NIVEAUX DE RAISONNEMENT — surcharges.
			 * La meme fiche annonce « adaptive thinking » actif par defaut et un
			 * effort configurable de low a max. L'entree pi-ai de
			 * `claude-sonnet-5` n'expose que xhigh et max, ce qui priverait
			 * l'utilisateur des niveaux intermediaires.
			 *
			 * La table ci-dessous reprend celle de `claude-opus-5-5`, le Claude
			 * le plus recent du catalogue et de la meme generation : c'est la
			 * convention en vigueur, et les valeurs de cablage « low »,
			 * « medium » et « high » y sont deja utilisees avec succes.
			 * `minimal` est declare `null` : le normalisateur l'ecarte, donc le
			 * niveau n'est pas propose, conformement a la fiche.
			 */
			thinkingLevelMap: {
				off: null,
				minimal: null,
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
		},
		{
			id: "claude-haiku-5-5",
			name: "Claude Haiku 5.5",
			extends: "claude-haiku-4-5",
			/**
			 * Sources officielles :
			 * https://platform.claude.com/docs/en/models/haiku-5-5/overview.md
			 * https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide
			 * https://platform.claude.com/docs/en/build-with-claude/effort
			 * 1M contexte, 128K sortie ; adaptive thinking, cinq efforts.
			 * Ne pas heriter du budget_tokens de Haiku 4.5 : il est refuse.
			 * On omet temperature (seule la valeur 1 serait admise).
			 * Les limites d'image de Haiku 4.5 restent conservatrices, pas une
			 * revendication des limites maximales du nouveau modele.
			 * pi-ai ne represente pas les paliers tarifaires : utiliser le palier
			 * >100K pour ne pas sous-estimer les longs contextes. Pour <=100K,
			 * entree/sortie/cache-read/cache-write 5m = .10/.50/.01/.125 $/MTok.
			 * Estimation API uniquement, pas une facturation de l'abonnement OAuth.
			 */
			contextWindow: 1_000_000,
			maxTokens: 128_000,
			cost: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
			thinkingLevelMap: {
				off: null,
				minimal: null,
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
			compat: { forceAdaptiveThinking: true, supportsTemperature: false, supportsStrictTools: true },
		},
		{
			id: "claude-fable-5-2",
			name: "Claude Fable 5.2",
			extends: "claude-fable-5-1",
			/**
			 * Sources officielles (modele lance le 2026-11-09) :
			 * https://platform.claude.com/docs/en/models/fable-5-2/overview.md
			 * https://platform.claude.com/docs/en/models/fable-5-2/migration-guide.md
			 *
			 * FENETRE DE CONTEXTE ET SORTIE — 1M de contexte, 128K de sortie,
			 * entrees texte + image : identiques a `claude-fable-5-1`, mais
			 * fixees ici pour ne pas dependre d'une future edition du catalogue.
			 *
			 * TARIFS — surcharges. 8 $ en entree, 40 $ en sortie, 0,20 $ en
			 * lecture de cache et 10 $ en ecriture de cache 5 min par million de
			 * tokens (Fable 5.1 : 10 / 50 / 0,25 / 12,5). L'ecriture 1 h (16 $)
			 * et le mode rapide ne sont pas representes par pi-ai. Estimation
			 * API uniquement, pas une facturation de l'abonnement OAuth.
			 *
			 * NIVEAUX DE RAISONNEMENT — surcharges. Le guide de migration
			 * confirme les cinq efforts (low a max, defaut « high ») avec
			 * adaptive thinking impossible a desactiver ; l'entree pi-ai de
			 * Fable 5.1 n'expose que xhigh et max. La table reprend celle de
			 * `claude-opus-5-5` : `off` et `minimal` a `null`, donc non proposes.
			 *
			 * COMPAT — la fusion est superficielle, l'objet est donc recopie en
			 * entier depuis Fable 5.1 en y ajoutant `supportsTemperature: false` :
			 * le guide impose d'omettre temperature, top_p et top_k (400 sinon),
			 * comme pour Opus 5.5 et Haiku 5.5.
			 *
			 * Les limites d'image et le cache de prompt sont herites de Fable 5.1
			 * (valeurs conservatrices, non revendiquees comme maximales).
			 */
			contextWindow: 1_000_000,
			maxTokens: 128_000,
			cost: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
			thinkingLevelMap: {
				off: null,
				minimal: null,
				low: "low",
				medium: "medium",
				high: "high",
				xhigh: "xhigh",
				max: "max",
			},
			compat: {
				supportsMidConvoEffort: true,
				supportsMidConvoSystemMessages: true,
				supportsMidConvoToolChanges: true,
				forceAdaptiveThinking: true,
				supportsTemperature: false,
				supportsStrictTools: true,
			},
		},
	],
	[MODEL_ADDITION_PROVIDERS.kimi]: [],
};

/** Champs indispensables pour qu'un modele sans heritage soit exploitable. */
const REQUIRED_ON_STANDALONE: readonly (keyof Model<Api>)[] = [
	"api",
	"provider",
	"baseUrl",
	"reasoning",
	"input",
	"cost",
	"contextWindow",
	"maxTokens",
];

export interface ModelAdditionDiagnostic {
	readonly id: string;
	readonly providerId: string;
	readonly reason: string;
}

export interface ResolvedModelAdditions {
	readonly models: readonly Model<Api>[];
	readonly diagnostics: readonly ModelAdditionDiagnostic[];
}

/**
 * Resout les ajouts d'un fournisseur contre son catalogue.
 *
 * Chaque entree est fusionnee avec son modele de reference (si `extends` est
 * present), puis validee. Une entree inexploitable est ecartee avec un
 * diagnostic plutot que de faire echouer le chargement du plugin : un catalogue
 * de modeles incomplet doit rester utilisable.
 *
 * @param providerId - identifiant pi-ai du fournisseur.
 * @param catalog - catalogue actuel, servant de source pour `extends`.
 * @param additions - table des ajouts ; `MODEL_ADDITIONS` par defaut (injectable en test).
 * @returns les modeles ajoutes et les diagnostics des entrees ecartees.
 */
export function resolveModelAdditions(
	providerId: string,
	catalog: readonly Model<Api>[],
	additions: Readonly<Record<string, readonly ModelAddition[]>> = MODEL_ADDITIONS,
): ResolvedModelAdditions {
	const declared = additions[providerId];
	if (declared === undefined || declared.length === 0) return { models: [], diagnostics: [] };

	const known = new Map<string, Model<Api>>(catalog.map((model) => [model.id, model]));
	const models: Model<Api>[] = [];
	const diagnostics: ModelAdditionDiagnostic[] = [];

	for (const addition of declared) {
		const { extends: baseId, ...overrides } = addition;
		if (typeof addition.id !== "string" || addition.id.trim() === "") {
			diagnostics.push({ id: "<sans id>", providerId, reason: "id manquant" });
			continue;
		}

		if (baseId === undefined) {
			const missing = REQUIRED_ON_STANDALONE.filter((field) => overrides[field] === undefined);
			if (missing.length > 0) {
				diagnostics.push({
					id: addition.id,
					providerId,
					reason: `sans 'extends', ces champs sont obligatoires : ${missing.join(", ")}`,
				});
				continue;
			}
			const standalone = { ...overrides, id: addition.id } as Model<Api>;
			known.set(standalone.id, standalone);
			models.push(standalone);
			continue;
		}

		const base = known.get(baseId);
		if (base === undefined) {
			diagnostics.push({
				id: addition.id,
				providerId,
				reason: `'extends: ${baseId}' ne correspond a aucun modele connu de ce fournisseur`,
			});
			continue;
		}
		const merged = { ...base, ...overrides, id: addition.id } as Model<Api>;
		known.set(merged.id, merged);
		models.push(merged);
	}

	return { models, diagnostics };
}

/**
 * Enveloppe un fournisseur pi-ai pour y ajouter les modeles de ce fichier.
 *
 * Les ajouts remplacent une entree de meme `id` et s'ajoutent a la fin sinon,
 * de sorte que l'ordre du catalogue d'origine reste stable pour l'interface.
 * Sans ajout configure, le fournisseur est retourne tel quel.
 *
 * @param provider - fournisseur pi-ai d'origine.
 * @param providerId - identifiant pi-ai du fournisseur.
 * @param additions - table des ajouts ; `MODEL_ADDITIONS` par defaut (injectable en test).
 * @returns le fournisseur, augmente le cas echeant.
 */
export function withModelAdditions(
	provider: Provider<Api>,
	providerId: string,
	additions: Readonly<Record<string, readonly ModelAddition[]>> = MODEL_ADDITIONS,
): Provider<Api> {
	const declared = additions[providerId];
	if (declared === undefined || declared.length === 0) return provider;

	return {
		...provider,
		getModels: () => {
			const catalog = provider.getModels();
			const { models } = resolveModelAdditions(providerId, catalog, additions);
			if (models.length === 0) return catalog;
			const merged = new Map<string, Model<Api>>(catalog.map((model) => [model.id, model]));
			for (const model of models) merged.set(model.id, model);
			return [...merged.values()];
		},
	};
}

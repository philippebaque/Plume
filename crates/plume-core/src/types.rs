use serde::{Deserialize, Serialize};

/// Mode principal demandé à Plume.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TaskMode {
    /// Correction stricte : orthographe, grammaire, conjugaison et typographie française,
    /// sans modifier le style ni la structure des phrases.
    #[default]
    Strict,
    /// Vérification de style / lourdeurs : signale répétitions, phrases trop longues et
    /// tournures passives sans réécrire le texte, avec alternatives entre parenthèses.
    StyleCheck,
    /// Propose plusieurs reformulations selon les tons demandés.
    Reformulate,
}

/// Format de balisage à préserver lors de la relecture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum MarkupFormat {
    #[default]
    Auto,
    Plain,
    Markdown,
    Latex,
    Html,
}

/// Ton de reformulation disponible.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReformulationTone {
    /// Plus clair, limpide et direct.
    Clear,
    /// Plus précis, exact et nuancé.
    Precise,
    /// Plus formel et soutenu.
    Formal,
    /// Plus professionnel et efficace.
    Professional,
    /// Plus familier, naturel et décontracté.
    Familiar,
    /// Parler « djeun » actuel (ado / urbain / Gen Z), naturel et expressif.
    Djeun,
    /// Plus technique, rigoureux et concis.
    Technical,
}

impl ReformulationTone {
    pub const ALL: [ReformulationTone; 7] = [
        Self::Clear,
        Self::Precise,
        Self::Formal,
        Self::Professional,
        Self::Familiar,
        Self::Djeun,
        Self::Technical,
    ];

    pub fn label_fr(self) -> &'static str {
        match self {
            Self::Clear => "Plus clair",
            Self::Precise => "Plus précis",
            Self::Formal => "Plus formel",
            Self::Professional => "Professionnel",
            Self::Familiar => "Familier",
            Self::Djeun => "Parler djeun",
            Self::Technical => "Plus technique",
        }
    }

    pub fn instruction_fr(self) -> &'static str {
        match self {
            Self::Clear => "Reformule pour rendre le texte plus clair, fluide, direct et immédiatement compréhensible, sans perdre d'information.",
            Self::Precise => "Reformule pour rendre le texte plus précis, exact et nuancé, en remplaçant les termes vagues ou ambigus.",
            Self::Formal => "Reformule dans un registre plus formel, soutenu et académique ou institutionnel, irréprochable sur la forme.",
            Self::Professional => "Reformule dans un registre professionnel, courtois, structuré et orienté action, adapté aux échanges d'entreprise et aux courriels de travail.",
            Self::Familiar => "Reformule dans un registre familier, chaleureux, naturel et décontracté (sans vulgarité), adapté à un message entre proches ou collègues proches.",
            Self::Djeun => "Reformule dans un registre « parler djeun » actuel (ado / jeune adulte naturel, touches urbaines ou Gen Z lisibles comme « en vrai », « du coup », « relou », « mood », « vibe »), fluide et expressif sans vulgarité gratuite, tout en gardant intact le sens d'origine.",
            Self::Technical => "Reformule dans un registre plus technique, rigoureux et concis, avec une terminologie exacte et structurée.",
        }
    }
}

/// Catégorie d'une correction effectuée.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChangeCategory {
    Orthographe,
    Grammaire,
    Conjugaison,
    Ponctuation,
    Typographie,
    Repetition,
    PhraseLongue,
    VoixPassive,
    Lourdeur,
    #[default]
    Autre,
}

/// Une correction ou remarque individuelle.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct CorrectionItem {
    pub original: String,
    pub corrected: String,
    #[serde(default)]
    pub category: ChangeCategory,
    pub reason: String,
    /// Astuce mnémotechnique courte à la Bescherelle (optionnelle).
    #[serde(default)]
    pub tip: String,
}

/// Une proposition de reformulation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReformulationItem {
    pub tone: ReformulationTone,
    pub label: String,
    pub text: String,
    pub summary: String,
}

/// Segment d'un diff mot-à-mot pour l'affichage dans l'interface.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffKind {
    Equal,
    Delete,
    Insert,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffSegment {
    pub kind: DiffKind,
    pub text: String,
}

/// Niveau de réflexion (reasoning) pour les modèles Gemini 3.x / 4.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThinkingLevel {
    /// Rapide et économique (recommandé pour la correction interactive).
    #[default]
    Low,
    /// Équilibré entre vitesse et profondeur d'analyse.
    Medium,
    /// Très poussé (plus lent et consomme davantage de jetons).
    High,
}

impl ThinkingLevel {
    pub fn as_api_str(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }

    pub fn label_fr(self) -> &'static str {
        match self {
            Self::Low => "Bas (Rapide et efficace)",
            Self::Medium => "Moyen (Équilibré)",
            Self::High => "Élevé (Très poussé)",
        }
    }
}

/// Requête d'analyse envoyée à `plume-core`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessRequest {
    pub text: String,
    #[serde(default)]
    pub mode: TaskMode,
    #[serde(default)]
    pub markup: MarkupFormat,
    /// Active la règle de préservation du balisage (Markdown, LaTeX, HTML).
    #[serde(default = "default_true")]
    pub preserve_markup: bool,
    /// Tons souhaités en mode `Reformulate` (par défaut : les 6 tons).
    #[serde(default)]
    pub tones: Vec<ReformulationTone>,
    /// Modèle Gemini à utiliser (surcharge optionnelle de la config).
    #[serde(default)]
    pub model: Option<String>,
    /// Niveau de réflexion Gemini (surcharge optionnelle de la config).
    #[serde(default)]
    pub thinking_level: Option<ThinkingLevel>,
    /// Force l'utilisation exclusive d'un seul moteur/LLM (aucun basculement si renseigné).
    #[serde(default)]
    pub forced_provider: Option<ProviderId>,
    /// Active les suggestions subtiles d'enrichissement lexical (opt-in, désactivé par défaut).
    #[serde(default)]
    pub vocab_suggestions: bool,
}

fn default_true() -> bool {
    true
}

/// Trace individuelle d'une tentative sur un assistant IA (principal ou secours).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderAttempt {
    /// Nom affiché de l'assistant ("Gemini", "Mistral AI", "Groq", "Local").
    pub provider: String,
    /// Identifiant exact du modèle sollicité.
    pub model: String,
    /// Niveau dans la chaîne ("principal", "secours Gemini", "secours 1", "secours 2", "local").
    pub tier: String,
    /// Numéro de tentative pour ce modèle (1, 2, ...).
    pub attempt: usize,
    /// État de la tentative ("trying", "ok", "timeout", "error").
    pub status: String,
    /// Code HTTP éventuel (ex. 503, 429, 402, 404).
    #[serde(default)]
    pub code: Option<u16>,
    /// Durée de la tentative en millisecondes.
    #[serde(default)]
    pub elapsed_ms: u64,
    /// Détail concis en français (ex. "503 surchargé", "timeout", "OK").
    #[serde(default)]
    pub detail: String,
}

/// Figure de style détectée en mode `StyleCheck` (avec méthode d'analyse rapide en 3 étapes).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StyleFigureItem {
    /// Identifiant normalisé (ex. "metaphore", "comparaison", "oxymore").
    #[serde(default)]
    pub id: String,
    /// Nom précis de la figure de style (ex. "Métaphore").
    pub name: String,
    /// Famille ("Analogie", "Amplification et insistance", "Opposition et atténuation", "Substitution et sonorité").
    #[serde(default)]
    pub family: String,
    /// Extrait exact du texte concerné.
    pub excerpt: String,
    /// Étape 1 : procédé repéré (sens, ordre des mots ou sons).
    #[serde(default)]
    pub procedure: String,
    /// Étape 3 : effet visé (poésie, ironie, drame, conviction, nuance…).
    #[serde(default)]
    pub effect: String,
    /// Recommandation brève sur une éventuelle lourdeur ou surcharge.
    #[serde(default)]
    pub heaviness_note: String,
}

/// Suggestion subtile d'enrichissement lexical (en marge, sans modifier le texte).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VocabSuggestionItem {
    /// Expression banale ou imprécise repérée dans le texte.
    pub original: String,
    /// Mot plus juste, littéraire ou oublié proposé (ex. "morigéner", "atermoyer").
    pub suggestion: String,
    /// Courte explication de nuance (≤ 12 mots).
    #[serde(default)]
    pub reason: String,
}

/// Résultat structuré retourné par Plume.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessResponse {
    pub mode: TaskMode,
    pub detected_markup: MarkupFormat,
    pub original_text: String,
    /// Texte corrigé (en mode `Strict`) ou texte original annoté entre parenthèses (en mode `StyleCheck`).
    pub result_text: String,
    /// Liste détaillée des corrections ou remarques de style.
    pub changes: Vec<CorrectionItem>,
    /// Propositions de reformulation (en mode `Reformulate`).
    pub reformulations: Vec<ReformulationItem>,
    /// Figures de style détectées (en mode `StyleCheck`).
    #[serde(default)]
    pub style_figures: Vec<StyleFigureItem>,
    /// Suggestions subtiles d'enrichissement lexical (si demandées).
    #[serde(default)]
    pub vocab_suggestions: Vec<VocabSuggestionItem>,
    /// Diff mot-à-mot entre `original_text` et `result_text`.
    pub diff: Vec<DiffSegment>,
    /// Avertissements non bloquants (ex. balise potentiellement modifiée).
    pub warnings: Vec<String>,
    /// Indique si le résultat provient de Gemini ou de la vérification typographique locale.
    pub provider: String,
    /// Historique des tentatives et bascules de modèles effectuées pour cette requête.
    #[serde(default)]
    pub attempts: Vec<ProviderAttempt>,
}

/// Identifiant d'un assistant ou correcteur dans la chaîne personnalisable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderId {
    Gemini,
    Groq,
    #[serde(rename = "languagetool")]
    LanguageTool,
    Grammalecte,
    #[serde(rename = "local_spell")]
    LocalSpell,
    Mistral,
}

impl ProviderId {
    pub const ALL: [ProviderId; 6] = [
        Self::Gemini,
        Self::Groq,
        Self::LanguageTool,
        Self::Grammalecte,
        Self::LocalSpell,
        Self::Mistral,
    ];

    pub fn label_fr(self) -> &'static str {
        match self {
            Self::Gemini => "Gemini",
            Self::Groq => "Groq",
            Self::LanguageTool => "LanguageTool",
            Self::Grammalecte => "Grammalecte",
            Self::LocalSpell => "Orthographe locale",
            Self::Mistral => "Mistral AI",
        }
    }
}

/// Chaîne par défaut : Gemini → Groq → LanguageTool (gratuit) → Grammalecte (local) → Orthographe locale (Rust) → Mistral AI (payant, ultime secours).
pub fn default_provider_chain() -> Vec<ProviderId> {
    vec![
        ProviderId::Gemini,
        ProviderId::Groq,
        ProviderId::LanguageTool,
        ProviderId::Grammalecte,
        ProviderId::LocalSpell,
        ProviderId::Mistral,
    ]
}

/// Normalise une chaîne personnalisée (supprime les doublons et ajoute tout fournisseur manquant).
pub fn normalize_provider_chain(raw: &[ProviderId]) -> Vec<ProviderId> {
    let mut out = Vec::with_capacity(6);
    for id in raw {
        if !out.contains(id) {
            out.push(*id);
        }
    }
    for id in default_provider_chain() {
        if !out.contains(&id) {
            out.push(id);
        }
    }
    out
}

/// Ordre prédéfini historique (conservé pour rétrocompatibilité de lecture de config).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ProviderOrder {
    /// Gemini → Groq → LanguageTool → Grammalecte → Mistral AI (défaut gratuit/local d'abord).
    #[default]
    GeminiGroqLtMistral,
    /// Mistral AI → Gemini → Groq → LanguageTool → Grammalecte (meilleure qualité française naturelle, API payante).
    MistralGeminiGroq,
    /// Gemini → Mistral AI → Groq → LanguageTool → Grammalecte (textes très longs ou confidentiels).
    GeminiMistralGroq,
    /// Groq → Gemini → LanguageTool → Grammalecte → Mistral AI (ultra rapide / confidentiel).
    GroqGeminiMistral,
}

impl ProviderOrder {
    pub fn sequence(self) -> Vec<ProviderId> {
        match self {
            Self::GeminiGroqLtMistral => default_provider_chain(),
            Self::MistralGeminiGroq => vec![
                ProviderId::Mistral,
                ProviderId::Gemini,
                ProviderId::Groq,
                ProviderId::LanguageTool,
                ProviderId::Grammalecte,
            ],
            Self::GeminiMistralGroq => vec![
                ProviderId::Gemini,
                ProviderId::Mistral,
                ProviderId::Groq,
                ProviderId::LanguageTool,
                ProviderId::Grammalecte,
            ],
            Self::GroqGeminiMistral => vec![
                ProviderId::Groq,
                ProviderId::Gemini,
                ProviderId::LanguageTool,
                ProviderId::Grammalecte,
                ProviderId::Mistral,
            ],
        }
    }

    pub fn label_fr(self) -> &'static str {
        match self {
            Self::GeminiGroqLtMistral => "Gemini → Groq → LanguageTool → Mistral",
            Self::MistralGeminiGroq => "Mistral AI → Gemini → Groq",
            Self::GeminiMistralGroq => "Gemini → Mistral AI → Groq",
            Self::GroqGeminiMistral => "Groq → Gemini → Mistral AI",
        }
    }
}

/// Configuration persistée de Plume.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlumeConfig {
    /// Ordre personnalisé des assistants/correcteurs (persisté entre sessions et mises à jour).
    #[serde(default = "default_provider_chain")]
    pub provider_chain: Vec<ProviderId>,
    /// Ancien champ conservé pour rétrocompatibilité serde.
    #[serde(default)]
    pub provider_order: ProviderOrder,
    #[serde(default)]
    pub gemini_api_key: String,
    #[serde(default = "default_model")]
    pub model: String,
    /// Niveau de réflexion (Bas / Moyen / Élevé) envoyé à Gemini.
    #[serde(default)]
    pub thinking_level: ThinkingLevel,
    /// Clé API Mistral AI.
    #[serde(default)]
    pub mistral_api_key: String,
    /// Modèle Mistral AI utilisé dans la chaîne.
    #[serde(default = "default_mistral_model")]
    pub mistral_model: String,
    /// Clé API Groq.
    #[serde(default)]
    pub groq_api_key: String,
    /// Modèle Groq utilisé dans la chaîne.
    #[serde(default = "default_groq_model")]
    pub groq_model: String,
    /// Active LanguageTool (API publique gratuite sans clé par défaut).
    #[serde(default = "default_true")]
    pub languagetool_enabled: bool,
    /// Endpoint LanguageTool personnalisé (vide = https://api.languagetool.org/v2/check).
    #[serde(default)]
    pub languagetool_url: String,
    /// Identifiant optionnel LanguageTool Plus.
    #[serde(default)]
    pub languagetool_username: String,
    /// Clé API optionnelle LanguageTool Plus.
    #[serde(default)]
    pub languagetool_api_key: String,
    /// Active Grammalecte (correcteur local hors-ligne : serveur HTTP ou CLI).
    #[serde(default = "default_true")]
    pub grammalecte_enabled: bool,
    /// Endpoint du serveur local Grammalecte (vide = http://127.0.0.1:8080/gc_text/fr).
    #[serde(default)]
    pub grammalecte_url: String,
    /// Active le correcteur orthographique français natif en Rust (100 % hors-ligne, zéro dépendance).
    #[serde(default = "default_true")]
    pub local_spell_enabled: bool,
    /// Raccourci global pour capturer et corriger la sélection (mode strict).
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    /// Raccourci global pour vérifier le style / lourdeurs.
    #[serde(default = "default_shortcut_style")]
    pub shortcut_style: String,
    /// Raccourci global pour reformuler la sélection.
    #[serde(default = "default_shortcut_reformulate")]
    pub shortcut_reformulate: String,
    #[serde(default = "default_bridge_port")]
    pub bridge_port: u16,
    #[serde(default = "default_true")]
    pub bridge_enabled: bool,
    #[serde(default = "default_true")]
    pub preserve_markup: bool,
    #[serde(default)]
    pub default_markup: MarkupFormat,
    #[serde(default = "default_true")]
    pub start_in_tray: bool,
    /// Lancer Plume automatiquement à l'ouverture de session.
    #[serde(default)]
    pub launch_at_startup: bool,
    /// Vérifier les mises à jour au lancement.
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
}

fn default_model() -> String {
    "gemini-3.5-flash-lite".to_string()
}

pub fn default_mistral_model() -> String {
    "mistral-small-latest".to_string()
}

pub fn default_groq_model() -> String {
    "openai/gpt-oss-120b".to_string()
}

fn default_shortcut() -> String {
    "CommandOrControl+Shift+E".to_string()
}

fn default_shortcut_style() -> String {
    "CommandOrControl+Shift+Y".to_string()
}

fn default_shortcut_reformulate() -> String {
    "CommandOrControl+Shift+R".to_string()
}

fn default_bridge_port() -> u16 {
    47831
}

impl Default for PlumeConfig {
    fn default() -> Self {
        Self {
            provider_chain: default_provider_chain(),
            provider_order: ProviderOrder::default(),
            gemini_api_key: std::env::var("GEMINI_API_KEY").unwrap_or_default(),
            model: default_model(),
            thinking_level: ThinkingLevel::default(),
            mistral_api_key: std::env::var("MISTRAL_API_KEY").unwrap_or_default(),
            mistral_model: default_mistral_model(),
            groq_api_key: std::env::var("GROQ_API_KEY").unwrap_or_default(),
            groq_model: default_groq_model(),
            languagetool_enabled: true,
            languagetool_url: String::new(),
            languagetool_username: String::new(),
            languagetool_api_key: String::new(),
            grammalecte_enabled: true,
            grammalecte_url: String::new(),
            local_spell_enabled: true,
            shortcut: default_shortcut(),
            shortcut_style: default_shortcut_style(),
            shortcut_reformulate: default_shortcut_reformulate(),
            bridge_port: default_bridge_port(),
            bridge_enabled: true,
            preserve_markup: true,
            default_markup: MarkupFormat::Auto,
            start_in_tray: true,
            launch_at_startup: false,
            auto_check_updates: true,
        }
    }
}

/// Informations sur l'application et la version.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub release_date: String,
    pub author: String,
    pub repository_url: String,
}

/// Résultat de vérification de mise à jour.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub current_date: String,
    pub latest_version: Option<String>,
    pub release_date: Option<String>,
    pub release_notes: Option<String>,
    pub download_url: Option<String>,
    pub release_url: String,
    pub update_available: bool,
    pub message: String,
}

use std::collections::HashSet;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::Deserialize;

/// Entrée de la banque curatée de vrais mots oubliés français.
/// Tous les mots listés ci-dessous ont été vérifiés comme `Catégorie:Lemmes en français`
/// sur le Wiktionnaire francophone (`fr.wiktionary.org`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ForgottenWordEntry {
    pub word: &'static str,
    pub part_of_speech: &'static str,
    pub gloss: &'static str,
}

pub const VERIFIED_FORGOTTEN_WORDS: &[ForgottenWordEntry] = &[
    ForgottenWordEntry { word: "morigéner", part_of_speech: "verbe transitif", gloss: "Réprimander d’un ton moralisateur ou paternaliste." },
    ForgottenWordEntry { word: "atermoiement", part_of_speech: "nom masculin", gloss: "Hésitation prolongée qui fait repousser une décision." },
    ForgottenWordEntry { word: "persifler", part_of_speech: "verbe transitif", gloss: "Railler avec une ironie fine, polie en apparence mais mordante." },
    ForgottenWordEntry { word: "flagorneur", part_of_speech: "nom et adjectif", gloss: "Personne qui flatte bassement pour obtenir une faveur." },
    ForgottenWordEntry { word: "billevesée", part_of_speech: "nom féminin", gloss: "Idée creuse, propos frivole ou absurde." },
    ForgottenWordEntry { word: "velléitaire", part_of_speech: "adjectif et nom", gloss: "Qui reste au stade des bonnes intentions sans passer à l’acte." },
    ForgottenWordEntry { word: "ergoter", part_of_speech: "verbe intransitif", gloss: "Chicaner sans fin sur des détails ou des mots." },
    ForgottenWordEntry { word: "tergiverser", part_of_speech: "verbe intransitif", gloss: "Hésiter, user de détours pour éviter de se décider." },
    ForgottenWordEntry { word: "barguigner", part_of_speech: "verbe intransitif", gloss: "Hésiter longuement, marchander au lieu de trancher." },
    ForgottenWordEntry { word: "pérorer", part_of_speech: "verbe intransitif", gloss: "Parler avec emphase et prétention, comme à la tribune." },
    ForgottenWordEntry { word: "vitupérer", part_of_speech: "verbe transitif", gloss: "Blâmer ou protester avec véhémence et indignation." },
    ForgottenWordEntry { word: "objurguer", part_of_speech: "verbe transitif", gloss: "Réprimander vivement et solennellement." },
    ForgottenWordEntry { word: "admonester", part_of_speech: "verbe transitif", gloss: "Adresser un avertissement ou une réprimande sévère." },
    ForgottenWordEntry { word: "tancer", part_of_speech: "verbe transitif", gloss: "Réprimander vertement quelqu’un." },
    ForgottenWordEntry { word: "chapitrer", part_of_speech: "verbe transitif", gloss: "Faire la morale à quelqu’un avec autorité." },
    ForgottenWordEntry { word: "semoncer", part_of_speech: "verbe transitif", gloss: "Gronder vivement pour une faute." },
    ForgottenWordEntry { word: "gourmander", part_of_speech: "verbe transitif", gloss: "Réprimander sur un ton ferme mais souvent bienveillant." },
    ForgottenWordEntry { word: "brocarder", part_of_speech: "verbe transitif", gloss: "Se moquer par des traits piquants ou satiriques." },
    ForgottenWordEntry { word: "dauber", part_of_speech: "verbe transitif", gloss: "Médire ou railler quelqu’un avec méchanceté." },
    ForgottenWordEntry { word: "gloser", part_of_speech: "verbe intransitif", gloss: "Commenter ou critiquer longuement, souvent en mal." },
    ForgottenWordEntry { word: "épiloguer", part_of_speech: "verbe intransitif", gloss: "Discuter sans fin sur une affaire déjà close." },
    ForgottenWordEntry { word: "musarder", part_of_speech: "verbe intransitif", gloss: "Perdre son temps à des riens en flânant." },
    ForgottenWordEntry { word: "baguenauder", part_of_speech: "verbe intransitif", gloss: "S’amuser à des vétilles ou se promener sans but." },
    ForgottenWordEntry { word: "batifoler", part_of_speech: "verbe intransitif", gloss: "Folâtrer, jouer gaiement comme un enfant." },
    ForgottenWordEntry { word: "folâtrer", part_of_speech: "verbe intransitif", gloss: "Se divertir avec légèreté et insouciance." },
    ForgottenWordEntry { word: "badiner", part_of_speech: "verbe intransitif", gloss: "Plaisanter avec grâce, traiter légèrement un sujet." },
    ForgottenWordEntry { word: "lanterner", part_of_speech: "verbe intransitif", gloss: "Traîner en longueur ou faire patienter inutilement." },
    ForgottenWordEntry { word: "galvauder", part_of_speech: "verbe transitif", gloss: "Dévaloriser ou gâcher par un usage négligent ou trop fréquent." },
    ForgottenWordEntry { word: "suborner", part_of_speech: "verbe transitif", gloss: "Corrompre ou séduire quelqu’un pour le pousser à une faute." },
    ForgottenWordEntry { word: "circonvenir", part_of_speech: "verbe transitif", gloss: "Tromper ou amener quelqu’un à ses fins par des ruses." },
    ForgottenWordEntry { word: "embobiner", part_of_speech: "verbe transitif", gloss: "Enjôler quelqu’un par des paroles habiles pour le manipuler." },
    ForgottenWordEntry { word: "gruger", part_of_speech: "verbe transitif", gloss: "Tromper quelqu’un pour le dépouiller de son argent ou de son dû." },
    ForgottenWordEntry { word: "flouer", part_of_speech: "verbe transitif", gloss: "Tromper quelqu’un en le privant de ce qui lui revenait." },
    ForgottenWordEntry { word: "spolier", part_of_speech: "verbe transitif", gloss: "Dépouiller quelqu’un de ses biens par ruse ou injustice." },
    ForgottenWordEntry { word: "obtempérer", part_of_speech: "verbe intransitif", gloss: "Obéir immédiatement à un ordre ou une injonction." },
    ForgottenWordEntry { word: "surseoir", part_of_speech: "verbe intransitif", gloss: "Suspendre ou remettre à plus tard une décision ou une action." },
    ForgottenWordEntry { word: "déroger", part_of_speech: "verbe intransitif", gloss: "Manquer à une règle, à un principe ou à son rang." },
    ForgottenWordEntry { word: "transiger", part_of_speech: "verbe intransitif", gloss: "Faire un compromis en cédant sur une partie de ses exigences." },
    ForgottenWordEntry { word: "acquiescer", part_of_speech: "verbe intransitif", gloss: "Consentir, approuver sans opposition." },
    ForgottenWordEntry { word: "obvier", part_of_speech: "verbe intransitif", gloss: "Prendre des mesures pour empêcher ou écarter un inconvénient." },
    ForgottenWordEntry { word: "exciper", part_of_speech: "verbe intransitif", gloss: "Invoquer un prétexte, un droit ou un motif pour se justifier." },
    ForgottenWordEntry { word: "arguer", part_of_speech: "verbe transitif", gloss: "Tirer argument d’un fait pour appuyer sa thèse." },
    ForgottenWordEntry { word: "augurer", part_of_speech: "verbe transitif", gloss: "Prédire ou présager l’issue d’une situation." },
    ForgottenWordEntry { word: "pressurer", part_of_speech: "verbe transitif", gloss: "Accabler quelqu’un d’impôts, d’exigences ou de contraintes." },
    ForgottenWordEntry { word: "houspiller", part_of_speech: "verbe transitif", gloss: "Malmener verbalement ou bousculer avec irritation." },
    ForgottenWordEntry { word: "rudoyer", part_of_speech: "verbe transitif", gloss: "Traiter avec dureté, brusquerie ou rudesse." },
    ForgottenWordEntry { word: "affrioler", part_of_speech: "verbe transitif", gloss: "Attirer par ce qui flatte le goût ou l’envie." },
    ForgottenWordEntry { word: "enjôler", part_of_speech: "verbe transitif", gloss: "Séduire par des manières douces et trompeuses." },
    ForgottenWordEntry { word: "amadouer", part_of_speech: "verbe transitif", gloss: "Apaiser ou gagner la bienveillance par des flatteries." },
    ForgottenWordEntry { word: "encenser", part_of_speech: "verbe transitif", gloss: "Couvrir de louanges excessives." },
    ForgottenWordEntry { word: "péricliter", part_of_speech: "verbe intransitif", gloss: "Décliner gravement, menacer de s’effondrer." },
    ForgottenWordEntry { word: "étioler", part_of_speech: "verbe transitif", gloss: "Affaiblir, faire perdre vigueur et éclat peu à peu." },
    ForgottenWordEntry { word: "exhumer", part_of_speech: "verbe transitif", gloss: "Remettre au jour une idée, un fait ou un texte oublié." },
    ForgottenWordEntry { word: "oblitérer", part_of_speech: "verbe transitif", gloss: "Effacer, faire disparaître progressivement ou annuler." },
    ForgottenWordEntry { word: "haranguer", part_of_speech: "verbe transitif", gloss: "S’adresser à une assemblée avec un discours vif et solennel." },
    ForgottenWordEntry { word: "contrister", part_of_speech: "verbe transitif", gloss: "Attrister profondément, chagriner." },
    ForgottenWordEntry { word: "ébahir", part_of_speech: "verbe transitif", gloss: "Frapper d’un grand étonnement mêlé de stupeur." },
    ForgottenWordEntry { word: "interloquer", part_of_speech: "verbe transitif", gloss: "Déconcerter quelqu’un au point de le laisser sans voix." },
    ForgottenWordEntry { word: "désarçonner", part_of_speech: "verbe transitif", gloss: "Déconcerter, faire perdre ses moyens à son interlocuteur." },
    ForgottenWordEntry { word: "décontenancer", part_of_speech: "verbe transitif", gloss: "Faire perdre contenance ou assurance à quelqu’un." },
    ForgottenWordEntry { word: "dessiller", part_of_speech: "verbe transitif", gloss: "Ouvrir les yeux à quelqu’un sur une vérité qu’il ignorait." },
    ForgottenWordEntry { word: "éconduire", part_of_speech: "verbe transitif", gloss: "Repousser poliment mais fermement une demande ou un visiteur." },
    ForgottenWordEntry { word: "congédier", part_of_speech: "verbe transitif", gloss: "Renvoyer quelqu’un en mettant fin à son entretien ou sa fonction." },
    ForgottenWordEntry { word: "choyer", part_of_speech: "verbe transitif", gloss: "Entourer de soins attentifs et affectueux." },
    ForgottenWordEntry { word: "mignarder", part_of_speech: "verbe transitif", gloss: "Traiter avec une délicatesse excessive ou affectée." },
    ForgottenWordEntry { word: "marri", part_of_speech: "adjectif", gloss: "Très contrarié, fâché ou désolé." },
    ForgottenWordEntry { word: "atrabilaire", part_of_speech: "adjectif et nom", gloss: "D’humeur sombre, chagrine, irritable et pessimiste." },
    ForgottenWordEntry { word: "bilieux", part_of_speech: "adjectif", gloss: "Facilement irritable, amer et de mauvaise humeur." },
    ForgottenWordEntry { word: "acariâtre", part_of_speech: "adjectif", gloss: "D’humeur hargneuse, difficile et querelleuse." },
    ForgottenWordEntry { word: "revêche", part_of_speech: "adjectif", gloss: "Rude, peu accueillant, rétif et désagréable." },
    ForgottenWordEntry { word: "irascible", part_of_speech: "adjectif", gloss: "Prompt à s’emporter, d’un tempérament colérique." },
    ForgottenWordEntry { word: "versatile", part_of_speech: "adjectif", gloss: "Qui change facilement d’avis, d’humeur ou de camp." },
    ForgottenWordEntry { word: "fantasque", part_of_speech: "adjectif", gloss: "Capricieux, imprévisible, guidé par sa fantaisie." },
    ForgottenWordEntry { word: "chimérique", part_of_speech: "adjectif", gloss: "Illusoire, irréalisable, né de la pure imagination." },
    ForgottenWordEntry { word: "fallacieux", part_of_speech: "adjectif", gloss: "Trompeur, destiné à induire en erreur sous une belle apparence." },
    ForgottenWordEntry { word: "spécieux", part_of_speech: "adjectif", gloss: "Qui semble vrai et convaincant mais reste faux sur le fond." },
    ForgottenWordEntry { word: "captieux", part_of_speech: "adjectif", gloss: "Subtilement trompeur, conçu pour piéger un interlocuteur." },
    ForgottenWordEntry { word: "sibyllin", part_of_speech: "adjectif", gloss: "Obscur, mystérieux, difficile à interpréter." },
    ForgottenWordEntry { word: "abscons", part_of_speech: "adjectif", gloss: "Obscur, incompréhensible, trop abstrus pour être suivi." },
    ForgottenWordEntry { word: "laconique", part_of_speech: "adjectif", gloss: "Bref et concis à l’extrême dans l’expression." },
    ForgottenWordEntry { word: "prolixe", part_of_speech: "adjectif", gloss: "Trop long, diffus, noyé dans des détails superflus." },
    ForgottenWordEntry { word: "verbeux", part_of_speech: "adjectif", gloss: "Abondant en paroles inutiles, creuses ou répétitives." },
    ForgottenWordEntry { word: "disert", part_of_speech: "adjectif", gloss: "Qui parle avec aisance, clarté et élégance." },
    ForgottenWordEntry { word: "loquace", part_of_speech: "adjectif", gloss: "Qui parle beaucoup et volontiers." },
    ForgottenWordEntry { word: "taciturne", part_of_speech: "adjectif", gloss: "Qui parle peu, par tempérament ou mélancolie." },
    ForgottenWordEntry { word: "circonspect", part_of_speech: "adjectif", gloss: "Prudent, réservé, qui pèse chaque parole et chaque geste." },
    ForgottenWordEntry { word: "sagace", part_of_speech: "adjectif", gloss: "Fin, lucide, capable de discerner ce qui échappe aux autres." },
    ForgottenWordEntry { word: "ingénu", part_of_speech: "adjectif", gloss: "Sincère, spontané et innocent jusqu’à la naïveté." },
    ForgottenWordEntry { word: "balourd", part_of_speech: "adjectif et nom", gloss: "Lourd, grossier, dénué de finesse et de tact." },
    ForgottenWordEntry { word: "pataud", part_of_speech: "adjectif et nom", gloss: "Maladroit, lourd dans ses gestes ou son allure." },
    ForgottenWordEntry { word: "guindé", part_of_speech: "adjectif", gloss: "Raide, maniéré, manquant de naturel." },
    ForgottenWordEntry { word: "ampoulé", part_of_speech: "adjectif", gloss: "Enflé, prétentieux et artificiellement solennel (style)." },
    ForgottenWordEntry { word: "grandiloquent", part_of_speech: "adjectif", gloss: "Qui use de grands mots pompeux hors de proportion." },
    ForgottenWordEntry { word: "docte", part_of_speech: "adjectif", gloss: "Profondément savant et érudit." },
    ForgottenWordEntry { word: "dilettante", part_of_speech: "nom et adjectif", gloss: "Amateur éclairé qui agit par plaisir, sans esprit de sérieux." },
    ForgottenWordEntry { word: "parcimonieux", part_of_speech: "adjectif", gloss: "Très économe, qui accorde les choses avec grande mesure." },
    ForgottenWordEntry { word: "ladre", part_of_speech: "adjectif et nom", gloss: "Avare à l’excès, mesquin et sordide." },
    ForgottenWordEntry { word: "pingre", part_of_speech: "adjectif et nom", gloss: "D’une avarice mesquine dans les petites dépenses." },
    ForgottenWordEntry { word: "vénal", part_of_speech: "adjectif", gloss: "Prêt à se vendre ou à agir uniquement par intérêt financier." },
    ForgottenWordEntry { word: "obséquieux", part_of_speech: "adjectif", gloss: "D’une politesse excessive et rampante par intérêt." },
    ForgottenWordEntry { word: "mielleux", part_of_speech: "adjectif", gloss: "D’une douceur forcée, affectée et peu sincère." },
    ForgottenWordEntry { word: "doucereux", part_of_speech: "adjectif", gloss: "Qui affecte une douceur fade ou hypocrite." },
    ForgottenWordEntry { word: "patelin", part_of_speech: "adjectif et nom", gloss: "Qui feint une douceur humble et conciliante pour tromper." },
    ForgottenWordEntry { word: "retors", part_of_speech: "adjectif", gloss: "Rusé, habile à déjouer les obstacles par des détours." },
    ForgottenWordEntry { word: "madré", part_of_speech: "adjectif", gloss: "Fin, rusé et rompu aux manœuvres habiles." },
    ForgottenWordEntry { word: "roué", part_of_speech: "adjectif et nom", gloss: "Très habile, cynique et peu scrupuleux dans ses manigances." },
    ForgottenWordEntry { word: "pusillanime", part_of_speech: "adjectif", gloss: "Peureux, timide, qui manque de courage devant la difficulté." },
    ForgottenWordEntry { word: "timoré", part_of_speech: "adjectif", gloss: "Craintif à l’excès, qui n’ose pas prendre de risque." },
    ForgottenWordEntry { word: "pleutre", part_of_speech: "adjectif et nom", gloss: "Lâche, méprisable par son manque de courage." },
    ForgottenWordEntry { word: "couard", part_of_speech: "adjectif et nom", gloss: "Poltron, qui fuit devant le danger ou l’effort." },
    ForgottenWordEntry { word: "veule", part_of_speech: "adjectif", gloss: "Mou, sans caractère ni volonté ferme." },
    ForgottenWordEntry { word: "indolent", part_of_speech: "adjectif", gloss: "Nonchalant, peu enclin à l’effort ou à l’action." },
    ForgottenWordEntry { word: "flegmatique", part_of_speech: "adjectif", gloss: "D’un calme imperturbable, peu sujet à l’émotion." },
    ForgottenWordEntry { word: "placide", part_of_speech: "adjectif", gloss: "Calme, paisible, difficile à émouvoir ou agiter." },
    ForgottenWordEntry { word: "débonnaire", part_of_speech: "adjectif", gloss: "D’une bonté facile, douce, parfois excessive." },
    ForgottenWordEntry { word: "affable", part_of_speech: "adjectif", gloss: "Accueillant, bienveillant et agréable dans le commerce." },
    ForgottenWordEntry { word: "magnanime", part_of_speech: "adjectif", gloss: "Généreux et indulgent, capable de pardonner avec grandeur." },
    ForgottenWordEntry { word: "frugal", part_of_speech: "adjectif", gloss: "Sobre et simple dans sa nourriture ou ses besoins." },
    ForgottenWordEntry { word: "péremptoire", part_of_speech: "adjectif", gloss: "Catégorique, tranchant, qui n’admet aucune réplique." },
    ForgottenWordEntry { word: "altier", part_of_speech: "adjectif", gloss: "Fier, noble, parfois teinté de hauteur distante." },
    ForgottenWordEntry { word: "fat", part_of_speech: "adjectif et nom", gloss: "Vaniteux, satisfait de lui-même avec affectation." },
    ForgottenWordEntry { word: "outrecuidant", part_of_speech: "adjectif", gloss: "D’une confiance excessive en soi, arrogant et présomptueux." },
    ForgottenWordEntry { word: "espiègle", part_of_speech: "adjectif", gloss: "Vif, malicieux et gentiment taquin." },
    ForgottenWordEntry { word: "narquois", part_of_speech: "adjectif", gloss: "Moqueur, ironique d’une façon fine et un peu railleuse." },
    ForgottenWordEntry { word: "goguenard", part_of_speech: "adjectif", gloss: "D’une moquerie narquoise, joviale mais gênante." },
    ForgottenWordEntry { word: "caustique", part_of_speech: "adjectif", gloss: "Mordant, sarcastique, d’une ironie qui pique." },
    ForgottenWordEntry { word: "acerbe", part_of_speech: "adjectif", gloss: "Rude, âpre et blessant dans la critique." },
    ForgottenWordEntry { word: "saugrenu", part_of_speech: "adjectif", gloss: "Absurde, bizarre, dénué de bon sens." },
    ForgottenWordEntry { word: "hétéroclite", part_of_speech: "adjectif", gloss: "Composé d’éléments disparates et mal assortis." },
    ForgottenWordEntry { word: "intempestif", part_of_speech: "adjectif", gloss: "Qui survient au mauvais moment, de façon inopportune." },
    ForgottenWordEntry { word: "idoine", part_of_speech: "adjectif", gloss: "Parfaitement adapté, convenant exactement à une fin." },
    ForgottenWordEntry { word: "salutaire", part_of_speech: "adjectif", gloss: "Bénéfique, qui produit un effet réparateur ou heureux." },
    ForgottenWordEntry { word: "inéluctable", part_of_speech: "adjectif", gloss: "Contre quoi on ne peut lutter, fatalement certain." },
    ForgottenWordEntry { word: "pérenne", part_of_speech: "adjectif", gloss: "Qui dure longtemps, qui se perpétue." },
    ForgottenWordEntry { word: "fugace", part_of_speech: "adjectif", gloss: "Bref, passager, qui s’échappe aussitôt." },
    ForgottenWordEntry { word: "suranné", part_of_speech: "adjectif", gloss: "Passé de mode, vieilli mais parfois empreint de charme." },
    ForgottenWordEntry { word: "désuet", part_of_speech: "adjectif", gloss: "Qui n’est plus en usage, tombé en désuétude." },
    ForgottenWordEntry { word: "vétuste", part_of_speech: "adjectif", gloss: "Très ancien et dégradé par le temps." },
    ForgottenWordEntry { word: "chenu", part_of_speech: "adjectif", gloss: "Aux cheveux blanchis par l’âge." },
    ForgottenWordEntry { word: "truculent", part_of_speech: "adjectif", gloss: "Haut en couleur, savoureux, vif et parfois cru." },
    ForgottenWordEntry { word: "gabegie", part_of_speech: "nom féminin", gloss: "Gaspillage désordonné d’argent, de moyens ou d’énergie." },
    ForgottenWordEntry { word: "incurie", part_of_speech: "nom féminin", gloss: "Manque total de soin, de prévoyance ou d’organisation." },
    ForgottenWordEntry { word: "impéritie", part_of_speech: "nom féminin", gloss: "Incapacité notoire, manque d’habileté dans une fonction." },
    ForgottenWordEntry { word: "morgue", part_of_speech: "nom féminin", gloss: "Fierté arrogante et méprisante affichée envers autrui." },
    ForgottenWordEntry { word: "fatuité", part_of_speech: "nom féminin", gloss: "Vanité naïve, satisfaction ridicule de soi-même." },
    ForgottenWordEntry { word: "avanie", part_of_speech: "nom féminin", gloss: "Humiliation, affront blessant et injuste." },
    ForgottenWordEntry { word: "camouflet", part_of_speech: "nom masculin", gloss: "Humiliation brutale, refus cinglant ou désaveu." },
    ForgottenWordEntry { word: "déconvenue", part_of_speech: "nom féminin", gloss: "Déception amère causée par un échec inattendu." },
    ForgottenWordEntry { word: "palinodie", part_of_speech: "nom féminin", gloss: "Reniement spectaculaire de ses propres déclarations passées." },
    ForgottenWordEntry { word: "argutie", part_of_speech: "nom féminin", gloss: "Raisonnement subtil et pointilleux mais de mauvaise foi." },
    ForgottenWordEntry { word: "bisbille", part_of_speech: "nom féminin", gloss: "Petite querelle, brouille mesquine et sans gravité." },
    ForgottenWordEntry { word: "algarade", part_of_speech: "nom féminin", gloss: "Brusque sortie colérique, vive dispute passagère." },
    ForgottenWordEntry { word: "esclandre", part_of_speech: "nom masculin", gloss: "Scandale bruyant provoqué en public." },
    ForgottenWordEntry { word: "esbroufe", part_of_speech: "nom féminin", gloss: "Manières tapageuses destinées à impressionner sans fond." },
    ForgottenWordEntry { word: "forfanterie", part_of_speech: "nom féminin", gloss: "Vantardise bruyante, prétention exagérée." },
    ForgottenWordEntry { word: "rodomontade", part_of_speech: "nom féminin", gloss: "Bravade, fanfaronnade ridicule." },
    ForgottenWordEntry { word: "baliverne", part_of_speech: "nom féminin", gloss: "Propos frivole, futile ou dépourvu de vérité." },
    ForgottenWordEntry { word: "sornette", part_of_speech: "nom féminin", gloss: "Sottise, histoire sans consistance ni intérêt." },
    ForgottenWordEntry { word: "calembredaine", part_of_speech: "nom féminin", gloss: "Propos chimérique, détour ou plaisanterie creuse." },
    ForgottenWordEntry { word: "faribole", part_of_speech: "nom féminin", gloss: "Bagatelle, récit futile ou baliverne." },
    ForgottenWordEntry { word: "fadaise", part_of_speech: "nom féminin", gloss: "Propos plat, insipide et dénué d’esprit." },
    ForgottenWordEntry { word: "aménité", part_of_speech: "nom féminin", gloss: "Douceur agréable dans les manières ou les paroles." },
    ForgottenWordEntry { word: "mansuétude", part_of_speech: "nom féminin", gloss: "Indulgence calme et bienveillance envers les fautes." },
    ForgottenWordEntry { word: "longanimité", part_of_speech: "nom féminin", gloss: "Patience constante à supporter les torts d’autrui." },
    ForgottenWordEntry { word: "duplicité", part_of_speech: "nom féminin", gloss: "Caractère de celui qui trompe en jouant double jeu." },
    ForgottenWordEntry { word: "félonie", part_of_speech: "nom féminin", gloss: "Trahison grave envers quelqu’un à qui l’on devait loyauté." },
    ForgottenWordEntry { word: "turpitude", part_of_speech: "nom féminin", gloss: "Bassesse morale, conduite honteuse ou ignoble." },
    ForgottenWordEntry { word: "opprobre", part_of_speech: "nom masculin", gloss: "Honte profonde et déshonneur public." },
    ForgottenWordEntry { word: "vicissitude", part_of_speech: "nom féminin", gloss: "Suite changeante de revers et de retours de fortune." },
    ForgottenWordEntry { word: "succédané", part_of_speech: "nom masculin", gloss: "Produit de remplacement généralement inférieur à l’original." },
    ForgottenWordEntry { word: "viatique", part_of_speech: "nom masculin", gloss: "Provisions, ressources ou soutien donnés pour un long voyage." },
    ForgottenWordEntry { word: "obole", part_of_speech: "nom féminin", gloss: "Modeste contribution ou somme d’argent donnée généreusement." },
    ForgottenWordEntry { word: "pécule", part_of_speech: "nom masculin", gloss: "Somme d’argent amassée peu à peu par son travail." },
    ForgottenWordEntry { word: "florilège", part_of_speech: "nom masculin", gloss: "Recueil de morceaux choisis, sélection d’excellents extraits." },
    ForgottenWordEntry { word: "opuscule", part_of_speech: "nom masculin", gloss: "Petit ouvrage littéraire ou scientifique." },
    ForgottenWordEntry { word: "diatribe", part_of_speech: "nom féminin", gloss: "Critique amère, virulente et souvent injuste." },
    ForgottenWordEntry { word: "philippique", part_of_speech: "nom féminin", gloss: "Discours violent et accusateur contre quelqu’un." },
    ForgottenWordEntry { word: "panégyrique", part_of_speech: "nom masculin", gloss: "Éloge solennel et appuyé d’une personne." },
    ForgottenWordEntry { word: "acmé", part_of_speech: "nom féminin", gloss: "Point culminant, sommet d’intensité ou de réussite." },
    ForgottenWordEntry { word: "étiage", part_of_speech: "nom masculin", gloss: "Niveau le plus bas d’un cours d’eau ou, au figuré, d’une activité." },
    ForgottenWordEntry { word: "imbroglio", part_of_speech: "nom masculin", gloss: "Situation confuse et embrouillée, difficile à démêler." },
    ForgottenWordEntry { word: "capharnaüm", part_of_speech: "nom masculin", gloss: "Lieu encombré d’objets en grand désordre." },
    ForgottenWordEntry { word: "charivari", part_of_speech: "nom masculin", gloss: "Vacarme moqueur ou grand désordre bruyant." },
    ForgottenWordEntry { word: "galimatias", part_of_speech: "nom masculin", gloss: "Discours confus, embrouillé et incompréhensible." },
    ForgottenWordEntry { word: "amphigouri", part_of_speech: "nom masculin", gloss: "Propos obscur, pompeux et dépourvu de sens clair." },
    ForgottenWordEntry { word: "logorrhée", part_of_speech: "nom féminin", gloss: "Flot intarissable de paroles souvent creuses." },
    ForgottenWordEntry { word: "brimborion", part_of_speech: "nom masculin", gloss: "Petit objet sans valeur, babiole insignifiante." },
    ForgottenWordEntry { word: "colifichet", part_of_speech: "nom masculin", gloss: "Ornement futile et sans grande valeur." },
    ForgottenWordEntry { word: "vétille", part_of_speech: "nom féminin", gloss: "Chose de peu d’importance, détail insignifiant." },
    ForgottenWordEntry { word: "aboulie", part_of_speech: "nom féminin", gloss: "Affaiblissement ou disparition de la volonté d’agir." },
    ForgottenWordEntry { word: "acédie", part_of_speech: "nom féminin", gloss: "Lassitude profonde, torpeur morale et perte de goût." },
    ForgottenWordEntry { word: "déréliction", part_of_speech: "nom féminin", gloss: "Sentiment d’abandon complet et de solitude morale." },
    ForgottenWordEntry { word: "courroux", part_of_speech: "nom masculin", gloss: "Colère vive, profonde et souvent solennelle." },
    ForgottenWordEntry { word: "ire", part_of_speech: "nom féminin", gloss: "Colère (terme ancien et littéraire)." },
    ForgottenWordEntry { word: "paltoquet", part_of_speech: "nom masculin", gloss: "Homme grossier, prétentieux et sans valeur." },
    ForgottenWordEntry { word: "bélître", part_of_speech: "nom masculin", gloss: "Homme méprisable, grossier et lâche." },
    ForgottenWordEntry { word: "faquin", part_of_speech: "nom masculin", gloss: "Personne insolente, vaniteuse et sans scrupule." },
    ForgottenWordEntry { word: "maraud", part_of_speech: "nom masculin", gloss: "Coquin, individu malhonnête ou sans mérite." },
    ForgottenWordEntry { word: "sacripant", part_of_speech: "nom masculin", gloss: "Mauvais sujet, chenapan un peu fripon." },
    ForgottenWordEntry { word: "cossard", part_of_speech: "nom et adjectif", gloss: "Très paresseux, qui répugne au moindre effort." },
    ForgottenWordEntry { word: "parangon", part_of_speech: "nom masculin", gloss: "Modèle parfait, exemple accompli d’une qualité." },
    ForgottenWordEntry { word: "achoppement", part_of_speech: "nom masculin", gloss: "Obstacle ou point précis qui bloque ou fait échouer." },
    ForgottenWordEntry { word: "conciliabule", part_of_speech: "nom masculin", gloss: "Entretien secret et mystérieux entre plusieurs personnes." },
    ForgottenWordEntry { word: "aréopage", part_of_speech: "nom masculin", gloss: "Assemblée savante ou groupe de personnes d’autorité." },
    ForgottenWordEntry { word: "coterie", part_of_speech: "nom féminin", gloss: "Petit groupe fermé qui s’entraide pour défendre ses intérêts." },
    ForgottenWordEntry { word: "camarilla", part_of_speech: "nom féminin", gloss: "Entourage influent qui manœuvre dans l’ombre." },
    ForgottenWordEntry { word: "kyrielle", part_of_speech: "nom féminin", gloss: "Longue suite monotone de choses ou de personnes." },
    ForgottenWordEntry { word: "oripeau", part_of_speech: "nom masculin", gloss: "Parure clinquante mais usée, faux brillant (souvent au pluriel)." },
    ForgottenWordEntry { word: "appeau", part_of_speech: "nom masculin", gloss: "Sifflet imitant un oiseau ; au figuré, piège séduisant." },
    ForgottenWordEntry { word: "entregent", part_of_speech: "nom masculin", gloss: "Habileté naturelle à se comporter en société et nouer des liens." },
    ForgottenWordEntry { word: "apophtegme", part_of_speech: "nom masculin", gloss: "Sentence courte, frappante et pleine de sagesse." },
    ForgottenWordEntry { word: "truisme", part_of_speech: "nom masculin", gloss: "Vérité tellement évidente qu’il est inutile de la dire." },
    ForgottenWordEntry { word: "lapalissade", part_of_speech: "nom féminin", gloss: "Vérité naïve et risible par son évidence absolue." },
    ForgottenWordEntry { word: "poncif", part_of_speech: "nom masculin", gloss: "Idée ou formule usée jusqu’à la banalité." },
    ForgottenWordEntry { word: "jérémiade", part_of_speech: "nom féminin", gloss: "Plainte incessante et monotone." },
    ForgottenWordEntry { word: "thrène", part_of_speech: "nom masculin", gloss: "Chant funèbre, plainte poétique exprimant le deuil." },
    ForgottenWordEntry { word: "ubuesque", part_of_speech: "adjectif", gloss: "Grotesque, absurde et excessif à la manière du père Ubu." },
    ForgottenWordEntry { word: "cornélien", part_of_speech: "adjectif", gloss: "Qui impose un choix déchirant entre deux devoirs égaux." },
];

fn normalize_key(word: &str) -> String {
    word.trim().to_lowercase()
}

fn current_seed() -> u64 {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x9E37_79B9_7F4A_7C15);
    // Mélange splitmix64 léger pour une répartition uniforme sans dépendance externe.
    let mut z = nanos.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// Tire un mot oublié vérifié sans remise parmi ceux absents de `exclude_words`.
/// Si tous les mots ont été vus, exclut au minimum les 30 plus récents pour éviter une répétition immédiate.
pub fn pick_forgotten_word(exclude_words: &[String]) -> &'static ForgottenWordEntry {
    pick_forgotten_word_with_seed(exclude_words, current_seed())
}

/// Variante déterministe de `pick_forgotten_word` (utile pour les tests unitaires).
pub fn pick_forgotten_word_with_seed(
    exclude_words: &[String],
    seed: u64,
) -> &'static ForgottenWordEntry {
    let excluded: HashSet<String> = exclude_words
        .iter()
        .map(|w| normalize_key(w))
        .filter(|w| !w.is_empty())
        .collect();

    let candidates: Vec<&'static ForgottenWordEntry> = VERIFIED_FORGOTTEN_WORDS
        .iter()
        .filter(|e| !excluded.contains(&normalize_key(e.word)))
        .collect();

    if !candidates.is_empty() {
        return candidates[(seed as usize) % candidates.len()];
    }

    // Tout le catalogue a été parcouru : on évite au moins les 30 derniers mots vus.
    let recent: HashSet<String> = exclude_words
        .iter()
        .rev()
        .take(30)
        .map(|w| normalize_key(w))
        .filter(|w| !w.is_empty())
        .collect();
    let recycled: Vec<&'static ForgottenWordEntry> = VERIFIED_FORGOTTEN_WORDS
        .iter()
        .filter(|e| !recent.contains(&normalize_key(e.word)))
        .collect();

    let pool = if recycled.is_empty() {
        VERIFIED_FORGOTTEN_WORDS
            .iter()
            .collect::<Vec<_>>()
    } else {
        recycled
    };
    pool[(seed as usize) % pool.len()]
}

#[derive(Debug, Deserialize)]
struct WiktionaryQueryResp {
    #[serde(default)]
    query: Option<WiktionaryQueryBody>,
}

#[derive(Debug, Deserialize)]
struct WiktionaryQueryBody {
    #[serde(default)]
    pages: serde_json::Map<String, serde_json::Value>,
}

/// Vérifie en direct sur `fr.wiktionary.org` qu'un mot existe bien comme lemme français.
/// - `Ok(true)` : page trouvée avec `Catégorie:Lemmes en français`
/// - `Ok(false)` : page absente (`missing`) ou non catégorisée comme lemme français
/// - `Err(_)` : erreur réseau / timeout (n'invalide pas un mot issu de la banque vérifiée)
pub async fn verify_french_word_wiktionary(
    http: &Client,
    word: &str,
    timeout_secs: u64,
) -> Result<bool, String> {
    let trimmed = word.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }

    let resp = http
        .get("https://fr.wiktionary.org/w/api.php")
        .header(
            "User-Agent",
            concat!("Plume/", env!("CARGO_PKG_VERSION"), " (philippe@baque.fr)"),
        )
        .query(&[
            ("action", "query"),
            ("titles", trimmed),
            ("prop", "categories"),
            ("clcategories", "Catégorie:Lemmes en français"),
            ("format", "json"),
        ])
        .timeout(Duration::from_secs(timeout_secs))
        .send()
        .await
        .map_err(|e| format!("Wiktionnaire inaccessible : {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Wiktionnaire HTTP {}", resp.status().as_u16()));
    }

    let payload: WiktionaryQueryResp = resp
        .json()
        .await
        .map_err(|e| format!("Réponse Wiktionnaire invalide : {e}"))?;

    let Some(pages) = payload.query.map(|q| q.pages) else {
        return Ok(false);
    };

    for page in pages.values() {
        if page.get("missing").is_some() {
            return Ok(false);
        }
        if let Some(cats) = page.get("categories").and_then(|v| v.as_array()) {
            if !cats.is_empty() {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

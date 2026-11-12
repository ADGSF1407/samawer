import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode
} from "react";

type Lang = "fr" | "wo";

const dictionary: Record<Lang, Record<string, string>> = {
  fr: {
    "app.name": "SamaWér",
    "app.tagline": "Votre dossier de santé portable, chiffré, même hors-ligne.",
    "nav.records": "Dossier",
    "nav.share": "Partage",
    "nav.audit": "Journal",
    "nav.settings": "Réglages",
    "nav.logout": "Verrouiller",
    "auth.login": "Se connecter",
    "auth.register": "Créer un compte",
    "auth.phone": "Téléphone",
    "auth.pin": "Code PIN (6 chiffres min.)",
    "auth.submitLogin": "Déverrouiller",
    "auth.submitRegister": "Créer mon dossier",
    "auth.working": "Calcul des clés…",
    "auth.recoveryTitle": "Votre phrase de récupération",
    "auth.recoveryHint": "Notez-la hors ligne. Elle est le seul moyen de récupérer votre dossier.",
    "auth.saved": "Je l'ai sauvegardée",
    "auth.unlockTitle": "Déverrouiller",
    "auth.switch": "Utiliser un autre numéro",
    "auth.recoverLink": "Récupérer mon dossier",
    "auth.recoverHeading": "Récupération du dossier",
    "auth.recoveryCode": "Phrase de récupération",
    "auth.newPin": "Nouveau code PIN",
    "auth.recoverSubmit": "Réinitialiser mon code",
    "auth.backToLogin": "Retour à la connexion",
    "records.title": "Mon dossier",
    "records.profile": "Profil",
    "records.allergies": "Allergies",
    "records.conditions": "Antécédents",
    "records.medications": "Traitements",
    "records.observations": "Mesures",
    "records.add": "Ajouter",
    "records.edit": "Modifier",
    "records.delete": "Supprimer",
    "records.save": "Enregistrer",
    "records.cancel": "Annuler",
    "records.empty": "Aucune entrée pour le moment.",
    "records.confirmDelete": "Supprimer cette entrée ?",
    "offline.banner": "Hors-ligne : vos modifications sont enregistrées sur cet appareil. Reconnectez-vous pour synchroniser.",
    "offline.pending": "{n} modification(s) en attente de synchronisation.",
    "offline.conflict": "Un conflit de version a été détecté. Vos modifications locales sont conservées.",
    "offline.force": "Écraser avec ma version",
    "share.title": "Partages",
    "share.subtitle": "Créez un lien temporaire, chiffré de bout en bout.",
    "share.emergency": "Carte d'urgence (7 jours)",
    "share.create": "Créer un partage",
    "share.label": "Libellé",
    "share.duration": "Durée",
    "share.duration15": "15 minutes",
    "share.duration24": "24 heures",
    "share.duration7": "7 jours",
    "share.link": "Lien de partage",
    "share.copy": "Copier",
    "share.copied": "Copié",
    "share.revoke": "Révoquer",
    "share.expires": "Expire le",
    "share.revoked": "Révoqué",
    "share.active": "Actif",
    "share.empty": "Aucun partage.",
    "share.warning": "Toute personne avec ce lien peut lire le résumé. Révoquez-le après usage.",
    "settings.title": "Réglages",
    "settings.subtitle": "Gérez l'accès à votre dossier sur cet appareil.",
    "settings.pinTitle": "Changer le code PIN",
    "settings.pinHint": "Votre phrase de récupération reste valable après le changement.",
    "settings.oldPin": "Code PIN actuel",
    "settings.newPin": "Nouveau code PIN (6 chiffres min.)",
    "settings.confirmPin": "Confirmer le nouveau code",
    "settings.submit": "Changer le code",
    "settings.working": "Mise à jour…",
    "settings.success": "Code PIN mis à jour. Les autres sessions sont déconnectées.",
    "settings.mismatch": "Les codes ne correspondent pas.",
    "settings.offline": "Hors-ligne : reconnectez-vous pour changer le code PIN.",
    "settings.rotateTitle": "Changer la clé de chiffrement",
    "settings.rotateHint":
      "Réchiffre tous les enregistrements avec une nouvelle clé de données. La phrase de récupération reste valable. Le cache hors ligne de cet appareil sera purgé.",
    "settings.rotateAction": "Changer la clé",
    "settings.rotateWorking": "Réchiffrement…",
    "settings.rotateSuccess": "Clé changée. Les autres sessions sont déconnectées.",
    "settings.deleteTitle": "Supprimer le dossier",
    "settings.deleteHint":
      "Efface définitivement toutes vos données du serveur et de cet appareil. Cette action est irréversible.",
    "settings.deleteAction": "Supprimer le dossier",
    "settings.deleteConfirmText":
      "Cette action est définitive : vos enregistrements, partages et l'historique d'accès seront effacés, et vous serez déconnecté. Le numéro pourra être réinscrit ensuite.",
    "settings.deleteConfirmAction": "Confirmer la suppression",
    "settings.deleteCancel": "Annuler",
    "settings.deleteWorking": "Suppression…",
    "audit.title": "Journal d'accès",
    "audit.empty": "Aucun accès enregistré.",
    "audit.view": "Consultation",
    "public.title": "Résumé de santé partagé",
    "public.expires": "Ce lien expire le",
    "public.unreadable": "Impossible de déchiffrer ce partage.",
    "public.expired": "Ce partage est expiré ou révoqué.",
    "common.loading": "Chargement…",
    "common.error": "Une erreur est survenue.",
    "common.retry": "Réessayer"
  },
  wo: {
    "app.name": "SamaWér",
    "app.tagline": "Sa dundu wér gi, ñu koy denc, ba mu des ci biir telefon bi.",
    "nav.records": "Dossier",
    "nav.share": "Séddoo",
    "nav.audit": "Xam-xam",
    "nav.settings": "Réglages",
    "nav.logout": "Tëj",
    "auth.login": "Duggu",
    "auth.register": "Sos kont",
    "auth.phone": "Telefon",
    "auth.pin": "Kod PIN (6 cifr yu ëmb)",
    "auth.submitLogin": "Ubbi",
    "auth.submitRegister": "Sos sama dossier",
    "auth.working": "Mbind miy sos…",
    "auth.recoveryTitle": "Sa baat bu delloo",
    "auth.recoveryHint": "Bind ko ci biti. Mooy tax mu man a delloo sa dossier.",
    "auth.saved": "Denc na ko",
    "auth.unlockTitle": "Ubbi",
    "auth.switch": "Jëfandikoo beneen nimero",
    "auth.recoverLink": "Delloo sama dossier",
    "auth.recoverHeading": "Delloo dossier bi",
    "auth.recoveryCode": "Baat bu delloo",
    "auth.newPin": "Kod PIN bu bees",
    "auth.recoverSubmit": "Soppi sama kod",
    "auth.backToLogin": "Dellu ci duggu",
    "records.title": "Sama dossier",
    "records.profile": "Profil",
    "records.allergies": "Allergies",
    "records.conditions": "Xam-xam yu jiitu",
    "records.medications": "Garab yi",
    "records.observations": "Mesure yi",
    "records.add": "Yokk",
    "records.edit": "Soppi",
    "records.delete": "Far",
    "records.save": "Denc",
    "records.cancel": "Bàyyi",
    "records.empty": "Amul dara ba tey.",
    "records.confirmDelete": "Far ndànk bii ?",
    "offline.banner": "Amul internet : sa soppi yi ñu denc ci telefon bi. Dellu ci internet ngir séddoo.",
    "offline.pending": "{n} soppi yu ñu denc, ñu ñëw séddoo.",
    "offline.conflict": "Am na jafe-jafe ci version yi. Sa soppi yi ñu denc nañu.",
    "offline.force": "Denc sama version",
    "share.title": "Séddoo yi",
    "share.subtitle": "Sos lienn bu yagg, bu ñu denc.",
    "share.emergency": "Kart u gaaw (7 fan)",
    "share.create": "Sos séddoo",
    "share.label": "Tur",
    "share.duration": "Yagg",
    "share.duration15": "15 simili",
    "share.duration24": "24 waxtu",
    "share.duration7": "7 fan",
    "share.link": "Lienn u séddoo",
    "share.copy": "Kopye",
    "share.copied": "Kopye na",
    "share.revoke": "Neenal",
    "share.expires": "Jeex na ci",
    "share.revoked": "Ñu neenal ko",
    "share.active": "Am na",
    "share.empty": "Amul séddoo.",
    "share.warning": "Képp bu am lienn bi man na jàng. Neenal ko su jeexee.",
    "settings.title": "Réglages",
    "settings.subtitle": "Say sa dossier ci telefon bii.",
    "settings.pinTitle": "Soppi kod PIN",
    "settings.pinHint": "Sa baat bu delloo dafay des ba noppi.",
    "settings.oldPin": "Kod PIN bi fi mu ne",
    "settings.newPin": "Kod PIN bu bees (6 cifr yu ëmb)",
    "settings.confirmPin": "Delloo kod bu bees",
    "settings.submit": "Soppi kod bi",
    "settings.working": "Muy soppi…",
    "settings.success": "Kod PIN bi soppiku na. Bépp session bu ëpp dañu ko tëj.",
    "settings.mismatch": "Kod yi ñu mësul.",
    "settings.offline": "Amul internet : dellu ci internet ngir soppi kod bi.",
    "settings.rotateTitle": "Soppi clé bi ñu koy denc",
    "settings.rotateHint":
      "Dafay denc lépp ak clé bu bees. Baat bu delloo dafay des. Denc bi nekk ci telefon bi dafay far.",
    "settings.rotateAction": "Soppi clé bi",
    "settings.rotateWorking": "Muy denc…",
    "settings.rotateSuccess": "Clé bi soppiku na. Bépp session bu ëpp dañu ko tëj.",
    "settings.deleteTitle": "Fàbb ci sa dossier",
    "settings.deleteHint":
      "Dafay fàbb bépp data ci serveer bi ak ci telefon bii. Diiwaatul, dul taxa añu jàll.",
    "settings.deleteAction": "Fàbb ci sa dossier",
    "settings.deleteConfirmText":
      "Loolu diiwaatul : ay denc yu sa dossier, ay partages ak listin bi duggu, ñu lépp dinañu fàbb, te duggu dëddu. Numéro bi mën na ñu ko jot dëpp.",
    "settings.deleteConfirmAction": "Mànda : fàbb ci",
    "settings.deleteCancel": "Defal",
    "settings.deleteWorking": "Muy fàbb…",
    "audit.title": "Xam-xam u duggu",
    "audit.empty": "Amul duggu bu ñu bind.",
    "audit.view": "Jàng",
    "public.title": "Résumé u wér gi ñu séddoo",
    "public.expires": "Lienn biy jeex ci",
    "public.unreadable": "Manul a jàng séddoo bii.",
    "public.expired": "Séddoo bii àpp na walla ñu neenal ko.",
    "common.loading": "Muy ñëw…",
    "common.error": "Am na jafe-jafe.",
    "common.retry": "Jéemaat"
  }
};

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const stored = localStorage.getItem("samawer.lang");
    return stored === "wo" ? "wo" : "fr";
  });

  const setLang = useCallback((next: Lang) => {
    localStorage.setItem("samawer.lang", next);
    setLangState(next);
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: (key: string) => dictionary[lang][key] ?? dictionary.fr[key] ?? key
    }),
    [lang, setLang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used within I18nProvider");
  return value;
}

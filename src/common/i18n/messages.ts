import { FEATURE_MESSAGES } from './feature-messages';
import type { StoreLocale } from './locale';

type Copy = Record<StoreLocale, string>;

/**
 * Every message the API sends to people, in each supported language.
 *
 * Keys are stable and sent to clients as `errorKey`, so they can branch on
 * them; never rename one that is in use. `{name}` placeholders are filled in
 * by `t()`. English is the fallback for anything missing.
 */
export const MESSAGES = {
  // Generic errors, used when an exception carries no key of its own.
  'errors.badRequest': {
    en: 'The request is invalid.',
    sq: 'Kërkesa është e pavlefshme.',
    de: 'Die Anfrage ist ungültig.',
    sr: 'Zahtev nije ispravan.',
  },
  'errors.unauthorized': {
    en: 'Please sign in to continue.',
    sq: 'Ju lutemi hyni për të vazhduar.',
    de: 'Bitte melden Sie sich an, um fortzufahren.',
    sr: 'Prijavite se da biste nastavili.',
  },
  'errors.forbidden': {
    en: 'You do not have access to this resource.',
    sq: 'Nuk keni qasje në këtë burim.',
    de: 'Sie haben keinen Zugriff auf diese Ressource.',
    sr: 'Nemate pristup ovom resursu.',
  },
  'errors.notFound': {
    en: 'The requested resource was not found.',
    sq: 'Burimi i kërkuar nuk u gjet.',
    de: 'Die angeforderte Ressource wurde nicht gefunden.',
    sr: 'Traženi resurs nije pronađen.',
  },
  'errors.conflict': {
    en: 'The request conflicts with the current state of the resource.',
    sq: 'Kërkesa bie ndesh me gjendjen aktuale të burimit.',
    de: 'Die Anfrage steht im Konflikt mit dem aktuellen Zustand der Ressource.',
    sr: 'Zahtev je u sukobu sa trenutnim stanjem resursa.',
  },
  'errors.payloadTooLarge': {
    en: 'The uploaded file is too large.',
    sq: 'Skedari i ngarkuar është shumë i madh.',
    de: 'Die hochgeladene Datei ist zu groß.',
    sr: 'Otpremljena datoteka je prevelika.',
  },
  'errors.unsupportedMediaType': {
    en: 'This file type is not supported.',
    sq: 'Ky lloj skedari nuk mbështetet.',
    de: 'Dieser Dateityp wird nicht unterstützt.',
    sr: 'Ovaj tip datoteke nije podržan.',
  },
  'errors.tooManyRequests': {
    en: 'Too many requests. Please wait a moment and try again.',
    sq: 'Shumë kërkesa. Prisni pak dhe provoni përsëri.',
    de: 'Zu viele Anfragen. Bitte warten Sie einen Moment und versuchen Sie es erneut.',
    sr: 'Previše zahteva. Sačekajte trenutak i pokušajte ponovo.',
  },
  'errors.server': {
    en: 'An unexpected server error occurred.',
    sq: 'Ndodhi një gabim i papritur në server.',
    de: 'Ein unerwarteter Serverfehler ist aufgetreten.',
    sr: 'Došlo je do neočekivane greške na serveru.',
  },
  'errors.invalidId': {
    en: 'The supplied ID is not valid.',
    sq: 'ID-ja e dhënë nuk është e vlefshme.',
    de: 'Die angegebene ID ist ungültig.',
    sr: 'Navedeni ID nije ispravan.',
  },
  'errors.uniqueConflict': {
    en: 'A record with the supplied unique value already exists.',
    sq: 'Ekziston tashmë një regjistrim me këtë vlerë unike.',
    de: 'Ein Datensatz mit diesem eindeutigen Wert existiert bereits.',
    sr: 'Zapis sa ovom jedinstvenom vrednošću već postoji.',
  },
  'errors.referenced': {
    en: 'The record is referenced by other records.',
    sq: 'Regjistrimi përdoret nga regjistrime të tjera.',
    de: 'Der Datensatz wird von anderen Datensätzen verwendet.',
    sr: 'Na ovaj zapis upućuju drugi zapisi.',
  },
  'errors.concurrentUpdate': {
    en: 'The request conflicted with a concurrent update. Please retry.',
    sq: 'Kërkesa u përplas me një përditësim të njëkohshëm. Provoni përsëri.',
    de: 'Die Anfrage kollidierte mit einer gleichzeitigen Änderung. Bitte versuchen Sie es erneut.',
    sr: 'Zahtev je u sukobu sa istovremenom izmenom. Pokušajte ponovo.',
  },
  'errors.recordNotFound': {
    en: 'The requested record was not found.',
    sq: 'Regjistrimi i kërkuar nuk u gjet.',
    de: 'Der angeforderte Datensatz wurde nicht gefunden.',
    sr: 'Traženi zapis nije pronađen.',
  },
  'errors.validationFailed': {
    en: 'Validation failed.',
    sq: 'Disa të dhëna nuk janë të vlefshme.',
    de: 'Einige Angaben sind ungültig.',
    sr: 'Neki podaci nisu ispravni.',
  },
  'errors.checkoutFailed': {
    en: 'Checkout validation failed.',
    sq: 'Porosia nuk mund të përfundohet.',
    de: 'Die Bestellung kann nicht abgeschlossen werden.',
    sr: 'Porudžbina ne može biti završena.',
  },

  // Authentication and access.
  'auth.invalidCredentials': {
    en: 'Invalid email or password.',
    sq: 'Email-i ose fjalëkalimi është i pasaktë.',
    de: 'E-Mail-Adresse oder Passwort ist falsch.',
    sr: 'Pogrešan email ili lozinka.',
  },
  'auth.accountSuspended': {
    en: 'The account is suspended or deactivated.',
    sq: 'Llogaria është pezulluar ose çaktivizuar.',
    de: 'Das Konto ist gesperrt oder deaktiviert.',
    sr: 'Nalog je suspendovan ili deaktiviran.',
  },
  'auth.accountInactive': {
    en: 'The account is not active.',
    sq: 'Llogaria nuk është aktive.',
    de: 'Das Konto ist nicht aktiv.',
    sr: 'Nalog nije aktivan.',
  },
  'auth.invalidRefreshToken': {
    en: 'Invalid refresh token.',
    sq: 'Sesioni është i pavlefshëm. Ju lutemi hyni përsëri.',
    de: 'Ihre Sitzung ist ungültig. Bitte melden Sie sich erneut an.',
    sr: 'Sesija nije važeća. Prijavite se ponovo.',
  },
  'auth.refreshTokenReuse': {
    en: 'Refresh token reuse detected.',
    sq: 'U zbulua ripërdorim i sesionit. Ju lutemi hyni përsëri.',
    de: 'Wiederverwendung der Sitzung erkannt. Bitte melden Sie sich erneut an.',
    sr: 'Otkrivena je ponovna upotreba sesije. Prijavite se ponovo.',
  },
  'auth.refreshTokenExpired': {
    en: 'Refresh token expired.',
    sq: 'Sesioni ka skaduar. Ju lutemi hyni përsëri.',
    de: 'Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.',
    sr: 'Sesija je istekla. Prijavite se ponovo.',
  },
  'auth.accessTokenRequired': {
    en: 'A valid access token is required.',
    sq: 'Ju lutemi hyni për të vazhduar.',
    de: 'Bitte melden Sie sich an, um fortzufahren.',
    sr: 'Prijavite se da biste nastavili.',
  },
  'auth.customerTokenRequired': {
    en: 'A valid customer access token is required.',
    sq: 'Ju lutemi hyni për të vazhduar.',
    de: 'Bitte melden Sie sich an, um fortzufahren.',
    sr: 'Prijavite se da biste nastavili.',
  },
  'auth.noUser': {
    en: 'No authenticated user was found.',
    sq: 'Nuk u gjet asnjë përdorues i identifikuar.',
    de: 'Es wurde kein angemeldeter Benutzer gefunden.',
    sr: 'Nije pronađen prijavljeni korisnik.',
  },
  'auth.noPermission': {
    en: 'You do not have permission for this action.',
    sq: 'Nuk keni leje për këtë veprim.',
    de: 'Sie haben keine Berechtigung für diese Aktion.',
    sr: 'Nemate dozvolu za ovu radnju.',
  },
  'auth.emailTaken': {
    en: 'An account with this email already exists.',
    sq: 'Ekziston tashmë një llogari me këtë email.',
    de: 'Ein Konto mit dieser E-Mail-Adresse existiert bereits.',
    sr: 'Nalog sa ovim email-om već postoji.',
  },
  'auth.passwordUnchanged': {
    en: 'The new password must differ from the current one.',
    sq: 'Fjalëkalimi i ri duhet të jetë i ndryshëm nga ai aktual.',
    de: 'Das neue Passwort muss sich vom aktuellen unterscheiden.',
    sr: 'Nova lozinka mora da se razlikuje od trenutne.',
  },
  'auth.passwordIncorrect': {
    en: 'The password is incorrect.',
    sq: 'Fjalëkalimi është i pasaktë.',
    de: 'Das Passwort ist falsch.',
    sr: 'Lozinka nije tačna.',
  },
  'auth.currentPasswordIncorrect': {
    en: 'The current password is incorrect.',
    sq: 'Fjalëkalimi aktual është i pasaktë.',
    de: 'Das aktuelle Passwort ist falsch.',
    sr: 'Trenutna lozinka nije tačna.',
  },
  'auth.currentPasswordRequired': {
    en: 'currentPassword is required to change the password.',
    sq: 'Për të ndryshuar fjalëkalimin duhet fjalëkalimi aktual.',
    de: 'Zum Ändern des Passworts ist das aktuelle Passwort erforderlich.',
    sr: 'Za promenu lozinke potrebna je trenutna lozinka.',
  },
  'auth.panelOnly': {
    en: 'Administrators use the web admin panel. Staff mode in the app is for managers, workers and interns.',
    sq: 'Administratorët përdorin panelin e administrimit në web. Modaliteti i stafit në aplikacion është për menaxherët, punëtorët dhe praktikantët.',
    de: 'Administratoren nutzen das Web-Adminpanel. Der Mitarbeitermodus der App ist für Manager, Mitarbeiter und Praktikanten.',
    sr: 'Administratori koriste veb administratorski panel. Režim osoblja u aplikaciji je za menadžere, radnike i pripravnike.',
  },
  'auth.codeInvalid': {
    en: 'This code is wrong or has expired. Check it, or request a new one.',
    sq: 'Ky kod është i gabuar ose ka skaduar. Kontrollojeni ose kërkoni një të ri.',
    de: 'Dieser Code ist falsch oder abgelaufen. Prüfen Sie ihn oder fordern Sie einen neuen an.',
    sr: 'Ovaj kod je pogrešan ili je istekao. Proverite ga ili zatražite novi.',
  },
  'auth.linkInvalid': {
    en: 'This link is invalid or has expired. Request a new one.',
    sq: 'Kjo lidhje është e pavlefshme ose ka skaduar. Kërkoni një të re.',
    de: 'Dieser Link ist ungültig oder abgelaufen. Fordern Sie einen neuen an.',
    sr: 'Ovaj link nije važeći ili je istekao. Zatražite novi.',
  },
  'auth.codeOrTokenRequired': {
    en: 'Send either the email and code, or the token from the link.',
    sq: 'Dërgoni ose email-in dhe kodin, ose token-in nga lidhja.',
    de: 'Senden Sie entweder E-Mail-Adresse und Code oder das Token aus dem Link.',
    sr: 'Pošaljite email i kod, ili token iz linka.',
  },
  'auth.resendTooSoon': {
    en: 'A code was sent a moment ago. Wait {seconds} seconds before asking for another.',
    sq: 'Një kod u dërgua pak më parë. Prisni {seconds} sekonda para se të kërkoni një tjetër.',
    de: 'Gerade wurde ein Code gesendet. Warten Sie {seconds} Sekunden, bevor Sie einen neuen anfordern.',
    sr: 'Kod je upravo poslat. Sačekajte {seconds} sekundi pre nego što zatražite novi.',
  },
  'auth.emailNotVerified': {
    en: 'Please confirm your email address first.',
    sq: 'Ju lutemi konfirmoni fillimisht adresën tuaj të email-it.',
    de: 'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse.',
    sr: 'Prvo potvrdite svoju email adresu.',
  },

  // Online payment (Stripe).
  'payment.unavailable': {
    en: 'Online payment is not available right now. Please try again shortly.',
    sq: 'Pagesa online nuk është e disponueshme tani. Provoni përsëri pas pak.',
    de: 'Die Online-Zahlung ist gerade nicht verfügbar. Bitte versuchen Sie es gleich noch einmal.',
    sr: 'Onlajn plaćanje trenutno nije dostupno. Pokušajte ponovo uskoro.',
  },
  'payment.notPayable': {
    en: 'This order does not need an online payment, or can no longer be paid.',
    sq: 'Kjo porosi nuk kërkon pagesë online ose nuk mund të paguhet më.',
    de: 'Diese Bestellung erfordert keine Online-Zahlung oder kann nicht mehr bezahlt werden.',
    sr: 'Ova porudžbina ne zahteva onlajn plaćanje ili se više ne može platiti.',
  },
  'payment.refundFailed': {
    en: 'The card refund could not be issued, so the order was not changed. Please try again.',
    sq: 'Rimbursimi në kartelë nuk mund të kryhej, prandaj porosia nuk u ndryshua. Provoni përsëri.',
    de: 'Die Kartenerstattung konnte nicht veranlasst werden, die Bestellung wurde daher nicht geändert. Bitte versuchen Sie es erneut.',
    sr: 'Povraćaj novca na karticu nije uspeo, pa porudžbina nije izmenjena. Pokušajte ponovo.',
  },
  'payment.webhookInvalid': {
    en: 'The webhook signature is missing or invalid.',
    sq: 'Nënshkrimi i webhook-ut mungon ose është i pavlefshëm.',
    de: 'Die Webhook-Signatur fehlt oder ist ungültig.',
    sr: 'Potpis webhook-a nedostaje ili nije ispravan.',
  },

  // Catalogue.
  'brand.notFound': {
    en: 'Brand not found.',
    sq: 'Marka nuk u gjet.',
    de: 'Marke nicht gefunden.',
    sr: 'Brend nije pronađen.',
  },
  'brand.inUse': {
    en: 'Brand is referenced by products. Pass force=true to detach products before deletion.',
    sq: 'Marka përdoret nga produkte. Shkëputni produktet para se ta fshini.',
    de: 'Die Marke wird von Produkten verwendet. Lösen Sie die Produkte vor dem Löschen.',
    sr: 'Brend koriste proizvodi. Odvojite proizvode pre brisanja.',
  },
  'category.notFound': {
    en: 'Category not found.',
    sq: 'Kategoria nuk u gjet.',
    de: 'Kategorie nicht gefunden.',
    sr: 'Kategorija nije pronađena.',
  },
  'category.ownParent': {
    en: 'A category cannot be its own parent.',
    sq: 'Një kategori nuk mund të jetë prind i vetvetes.',
    de: 'Eine Kategorie kann nicht ihre eigene übergeordnete Kategorie sein.',
    sr: 'Kategorija ne može biti sama sebi nadređena.',
  },
  'category.underDescendant': {
    en: 'A category cannot be moved under one of its own subcategories.',
    sq: 'Një kategori nuk mund të zhvendoset nën një nga nënkategoritë e saj.',
    de: 'Eine Kategorie kann nicht unter eine ihrer eigenen Unterkategorien verschoben werden.',
    sr: 'Kategorija ne može biti premeštena pod sopstvenu potkategoriju.',
  },
  'category.inUse': {
    en: 'Category is referenced by products. Pass force=true to detach products before deletion.',
    sq: 'Kategoria përdoret nga produkte. Shkëputni produktet para se ta fshini.',
    de: 'Die Kategorie wird von Produkten verwendet. Lösen Sie die Produkte vor dem Löschen.',
    sr: 'Kategoriju koriste proizvodi. Odvojite proizvode pre brisanja.',
  },
  'product.notFound': {
    en: 'Product not found.',
    sq: 'Produkti nuk u gjet.',
    de: 'Produkt nicht gefunden.',
    sr: 'Proizvod nije pronađen.',
  },
  'product.gone': {
    en: 'Product no longer exists.',
    sq: 'Produkti nuk ekziston më.',
    de: 'Das Produkt existiert nicht mehr.',
    sr: 'Proizvod više ne postoji.',
  },
  'product.variantMismatch': {
    en: 'Variant does not belong to product.',
    sq: 'Varianti nuk i përket produktit.',
    de: 'Die Variante gehört nicht zu diesem Produkt.',
    sr: 'Varijanta ne pripada proizvodu.',
  },
  'product.discountNotBelowBase': {
    en: 'discountPrice must be less than basePrice.',
    sq: 'Çmimi me zbritje duhet të jetë më i ulët se çmimi bazë.',
    de: 'Der Rabattpreis muss niedriger als der Grundpreis sein.',
    sr: 'Cena sa popustom mora biti niža od osnovne cene.',
  },
  'product.costAboveBase': {
    en: 'costPrice must be less than or equal to basePrice.',
    sq: 'Kostoja nuk mund të jetë më e lartë se çmimi bazë.',
    de: 'Der Einkaufspreis darf den Grundpreis nicht übersteigen.',
    sr: 'Nabavna cena ne može biti veća od osnovne cene.',
  },
  'deal.notFound': {
    en: 'Deal not found.',
    sq: 'Oferta nuk u gjet.',
    de: 'Angebot nicht gefunden.',
    sr: 'Ponuda nije pronađena.',
  },
  'deal.percentageTooHigh': {
    en: 'Percentage deals cannot exceed 100%.',
    sq: 'Ofertat me përqindje nuk mund të kalojnë 100%.',
    de: 'Prozentuale Angebote dürfen 100 % nicht überschreiten.',
    sr: 'Procentualne ponude ne mogu preći 100%.',
  },
  'deal.endsBeforeStart': {
    en: 'endsAt must be after startsAt.',
    sq: 'Data e përfundimit duhet të jetë pas datës së fillimit.',
    de: 'Das Enddatum muss nach dem Startdatum liegen.',
    sr: 'Datum završetka mora biti posle datuma početka.',
  },
  'review.notFound': {
    en: 'Review not found.',
    sq: 'Vlerësimi nuk u gjet.',
    de: 'Bewertung nicht gefunden.',
    sr: 'Recenzija nije pronađena.',
  },
  'review.alreadyReviewed': {
    en: 'You have already reviewed this product.',
    sq: 'E keni vlerësuar tashmë këtë produkt.',
    de: 'Sie haben dieses Produkt bereits bewertet.',
    sr: 'Već ste ocenili ovaj proizvod.',
  },

  // Inventory.
  'inventory.itemNotFound': {
    en: 'Inventory item not found.',
    sq: 'Artikulli i inventarit nuk u gjet.',
    de: 'Lagerartikel nicht gefunden.',
    sr: 'Stavka zaliha nije pronađena.',
  },
  'inventory.targetRequired': {
    en: 'productId or variantId is required.',
    sq: 'Kërkohet produkti ose varianti.',
    de: 'Produkt oder Variante ist erforderlich.',
    sr: 'Potreban je proizvod ili varijanta.',
  },
  'inventory.overrideAdminOnly': {
    en: 'Only administrators can override negative stock protection.',
    sq: 'Vetëm administratorët mund të anashkalojnë mbrojtjen nga stoku negativ.',
    de: 'Nur Administratoren können den Schutz vor negativem Bestand aufheben.',
    sr: 'Samo administratori mogu da zaobiđu zaštitu od negativnih zaliha.',
  },
  'inventory.negativeStock': {
    en: 'Stock may not go below zero without admin override.',
    sq: 'Stoku nuk mund të shkojë nën zero pa leje të administratorit.',
    de: 'Der Bestand darf ohne Administratorfreigabe nicht unter null fallen.',
    sr: 'Zalihe ne mogu pasti ispod nule bez odobrenja administratora.',
  },
  'inventory.insufficientStock': {
    en: 'Insufficient stock for {name}.',
    sq: 'Stok i pamjaftueshëm për {name}.',
    de: 'Nicht genügend Bestand für {name}.',
    sr: 'Nedovoljno zaliha za {name}.',
  },
  'warehouse.notFound': {
    en: 'Warehouse not found.',
    sq: 'Magazina nuk u gjet.',
    de: 'Lager nicht gefunden.',
    sr: 'Magacin nije pronađen.',
  },
  'warehouse.isDefault': {
    en: 'This is the default warehouse. Choose another default in settings first.',
    sq: 'Kjo është magazina kryesore. Zgjidhni fillimisht një tjetër në cilësime.',
    de: 'Dies ist das Standardlager. Wählen Sie zuerst in den Einstellungen ein anderes Standardlager.',
    sr: 'Ovo je podrazumevani magacin. Prvo izaberite drugi podrazumevani u podešavanjima.',
  },
  'warehouse.hasStock': {
    en: 'Warehouse still holds stock. Move or adjust it to zero first.',
    sq: 'Magazina ka ende stok. Zhvendoseni ose rregullojeni në zero fillimisht.',
    de: 'Das Lager enthält noch Bestand. Verschieben oder korrigieren Sie ihn zuerst auf null.',
    sr: 'Magacin još ima zalihe. Prvo ih premestite ili svedite na nulu.',
  },
  'warehouse.hasHistory': {
    en: 'Warehouse has stock movement history. Deactivate it instead of deleting.',
    sq: 'Magazina ka histori lëvizjesh stoku. Çaktivizojeni në vend që ta fshini.',
    de: 'Das Lager hat eine Bestandshistorie. Deaktivieren Sie es, statt es zu löschen.',
    sr: 'Magacin ima istoriju kretanja zaliha. Deaktivirajte ga umesto brisanja.',
  },
  'settings.invalidWarehouse': {
    en: 'defaultWarehouseId must reference an existing warehouse.',
    sq: 'Magazina kryesore duhet të jetë një magazinë ekzistuese.',
    de: 'Das Standardlager muss ein vorhandenes Lager sein.',
    sr: 'Podrazumevani magacin mora biti postojeći magacin.',
  },

  // Media and uploads.
  'media.invalidType': {
    en: 'Only JPEG, PNG, WebP, GIF or AVIF images can be uploaded.',
    sq: 'Mund të ngarkohen vetëm imazhe JPEG, PNG, WebP, GIF ose AVIF.',
    de: 'Es können nur JPEG-, PNG-, WebP-, GIF- oder AVIF-Bilder hochgeladen werden.',
    sr: 'Mogu se otpremiti samo JPEG, PNG, WebP, GIF ili AVIF slike.',
  },
  'media.fileRequired': {
    en: 'An image file is required (field "file").',
    sq: 'Kërkohet një skedar imazhi.',
    de: 'Eine Bilddatei ist erforderlich.',
    sr: 'Potrebna je slika.',
  },
  'media.notFound': {
    en: 'Media asset not found.',
    sq: 'Skedari media nuk u gjet.',
    de: 'Mediendatei nicht gefunden.',
    sr: 'Medijski fajl nije pronađen.',
  },
  'upload.imageRequired': {
    en: 'An image file is required.',
    sq: 'Kërkohet një skedar imazhi.',
    de: 'Eine Bilddatei ist erforderlich.',
    sr: 'Potrebna je slika.',
  },
  'upload.invalidImageType': {
    en: 'Only JPEG, PNG, WebP, GIF or HEIC images are allowed.',
    sq: 'Lejohen vetëm imazhe JPEG, PNG, WebP, GIF ose HEIC.',
    de: 'Es sind nur JPEG-, PNG-, WebP-, GIF- oder HEIC-Bilder erlaubt.',
    sr: 'Dozvoljene su samo JPEG, PNG, WebP, GIF ili HEIC slike.',
  },

  // Orders.
  'order.notFound': {
    en: 'Order not found.',
    sq: 'Porosia nuk u gjet.',
    de: 'Bestellung nicht gefunden.',
    sr: 'Porudžbina nije pronađena.',
  },
  'order.cannotRefund': {
    en: 'Order is {status} and cannot be refunded.',
    sq: 'Porosia është {status} dhe nuk mund të rimbursohet.',
    de: 'Die Bestellung ist {status} und kann nicht erstattet werden.',
    sr: 'Porudžbina je {status} i ne može se refundirati.',
  },
  'order.refundAlreadyRequested': {
    en: 'A refund was already requested for this order.',
    sq: 'Për këtë porosi është kërkuar tashmë rimbursim.',
    de: 'Für diese Bestellung wurde bereits eine Erstattung angefordert.',
    sr: 'Za ovu porudžbinu je već zatražen povraćaj novca.',
  },
  'order.noOpenRefund': {
    en: 'This order has no open refund request.',
    sq: 'Kjo porosi nuk ka kërkesë të hapur për rimbursim.',
    de: 'Für diese Bestellung gibt es keine offene Erstattungsanfrage.',
    sr: 'Ova porudžbina nema otvoren zahtev za povraćaj novca.',
  },
  'order.statusLocked': {
    en: 'Order is {status} and can no longer change status.',
    sq: 'Porosia është {status} dhe statusi i saj nuk mund të ndryshohet më.',
    de: 'Die Bestellung ist {status}; ihr Status kann nicht mehr geändert werden.',
    sr: 'Porudžbina je {status} i njen status se više ne može menjati.',
  },
  'order.alreadyInStatus': {
    en: 'Order is already {status}.',
    sq: 'Porosia është tashmë {status}.',
    de: 'Die Bestellung ist bereits {status}.',
    sr: 'Porudžbina je već {status}.',
  },
  'order.deliveredCannotCancel': {
    en: 'Delivered orders cannot be cancelled. Issue a refund instead.',
    sq: 'Porositë e dorëzuara nuk mund të anulohen. Bëni rimbursim në vend të kësaj.',
    de: 'Zugestellte Bestellungen können nicht storniert werden. Erstatten Sie sie stattdessen.',
    sr: 'Isporučene porudžbine ne mogu se otkazati. Umesto toga izvršite povraćaj novca.',
  },
  'order.changedConcurrently': {
    en: 'The order was changed by someone else. Reload it and try again.',
    sq: 'Porosia u ndryshua nga dikush tjetër. Ringarkojeni dhe provoni përsëri.',
    de: 'Die Bestellung wurde von jemand anderem geändert. Laden Sie sie neu und versuchen Sie es erneut.',
    sr: 'Porudžbinu je izmenio neko drugi. Osvežite je i pokušajte ponovo.',
  },
  'order.cannotCancel': {
    en: 'This order can no longer be cancelled.',
    sq: 'Kjo porosi nuk mund të anulohet më.',
    de: 'Diese Bestellung kann nicht mehr storniert werden.',
    sr: 'Ova porudžbina se više ne može otkazati.',
  },
  'invoice.linkInvalid': {
    en: 'Invoice link is invalid or has expired.',
    sq: 'Lidhja e faturës është e pavlefshme ose ka skaduar.',
    de: 'Der Rechnungslink ist ungültig oder abgelaufen.',
    sr: 'Link fakture nije važeći ili je istekao.',
  },
  'invoice.notIssued': {
    en: 'No invoice was issued for this order.',
    sq: 'Për këtë porosi nuk është lëshuar faturë.',
    de: 'Für diese Bestellung wurde keine Rechnung ausgestellt.',
    sr: 'Za ovu porudžbinu nije izdata faktura.',
  },

  // Order status, as a word inside the order messages above.
  'orderStatus.PENDING': {
    en: 'pending',
    sq: 'në pritje',
    de: 'ausstehend',
    sr: 'na čekanju',
  },
  'orderStatus.PROCESSING': {
    en: 'processing',
    sq: 'në përpunim',
    de: 'in Bearbeitung',
    sr: 'u obradi',
  },
  'orderStatus.SHIPPED': {
    en: 'shipped',
    sq: 'e dërguar',
    de: 'versandt',
    sr: 'poslata',
  },
  'orderStatus.DELIVERED': {
    en: 'delivered',
    sq: 'e dorëzuar',
    de: 'zugestellt',
    sr: 'isporučena',
  },
  'orderStatus.CANCELLED': {
    en: 'cancelled',
    sq: 'e anuluar',
    de: 'storniert',
    sr: 'otkazana',
  },
  'orderStatus.REFUNDED': {
    en: 'refunded',
    sq: 'e rimbursuar',
    de: 'erstattet',
    sr: 'refundirana',
  },

  // Cart, coupons and checkout.
  'cart.productUnavailable': {
    en: 'This product is no longer available.',
    sq: 'Ky produkt nuk është më i disponueshëm.',
    de: 'Dieses Produkt ist nicht mehr verfügbar.',
    sr: 'Ovaj proizvod više nije dostupan.',
  },
  'cart.chooseProductOption': {
    en: 'Please choose a product option.',
    sq: 'Ju lutemi zgjidhni një opsion të produktit.',
    de: 'Bitte wählen Sie eine Produktoption.',
    sr: 'Izaberite opciju proizvoda.',
  },
  'cart.chooseOption': {
    en: 'Please choose an option.',
    sq: 'Ju lutemi zgjidhni një opsion.',
    de: 'Bitte wählen Sie eine Option.',
    sr: 'Izaberite opciju.',
  },
  'cart.optionMismatch': {
    en: 'The selected option does not belong to this product.',
    sq: 'Opsioni i zgjedhur nuk i përket këtij produkti.',
    de: 'Die gewählte Option gehört nicht zu diesem Produkt.',
    sr: 'Izabrana opcija ne pripada ovom proizvodu.',
  },
  'cart.outOfStock': {
    en: 'Out of stock.',
    sq: 'Nuk ka në stok.',
    de: 'Nicht vorrätig.',
    sr: 'Nema na stanju.',
  },
  'cart.onlyLeft': {
    en: 'Only {count} left in stock.',
    sq: 'Kanë mbetur vetëm {count} në stok.',
    de: 'Nur noch {count} auf Lager.',
    sr: 'Na stanju je ostalo samo {count}.',
  },
  'cart.itemNotFound': {
    en: 'Cart item not found.',
    sq: 'Artikulli i shportës nuk u gjet.',
    de: 'Warenkorbartikel nicht gefunden.',
    sr: 'Stavka korpe nije pronađena.',
  },
  'cart.empty': {
    en: 'Your cart is empty.',
    sq: 'Shporta juaj është bosh.',
    de: 'Ihr Warenkorb ist leer.',
    sr: 'Vaša korpa je prazna.',
  },
  'coupon.invalid': {
    en: 'This coupon code is not valid.',
    sq: 'Ky kod kuponi nuk është i vlefshëm.',
    de: 'Dieser Gutscheincode ist ungültig.',
    sr: 'Ovaj kod kupona nije važeći.',
  },
  'coupon.notStarted': {
    en: 'This coupon is not active yet.',
    sq: 'Ky kupon nuk është ende aktiv.',
    de: 'Dieser Gutschein ist noch nicht aktiv.',
    sr: 'Ovaj kupon još nije aktivan.',
  },
  'coupon.expired': {
    en: 'This coupon has expired.',
    sq: 'Ky kupon ka skaduar.',
    de: 'Dieser Gutschein ist abgelaufen.',
    sr: 'Ovaj kupon je istekao.',
  },
  'coupon.usageLimit': {
    en: 'This coupon has reached its usage limit.',
    sq: 'Ky kupon ka arritur kufirin e përdorimit.',
    de: 'Dieser Gutschein hat sein Nutzungslimit erreicht.',
    sr: 'Ovaj kupon je dostigao ograničenje korišćenja.',
  },
  'coupon.minimumOrder': {
    en: 'This coupon requires a minimum order of {minimum}.',
    sq: 'Ky kupon kërkon një porosi minimale prej {minimum}.',
    de: 'Dieser Gutschein erfordert einen Mindestbestellwert von {minimum}.',
    sr: 'Ovaj kupon zahteva minimalnu porudžbinu od {minimum}.',
  },
  'shipping.unavailable': {
    en: 'The selected shipping method is not available.',
    sq: 'Mënyra e zgjedhur e dërgesës nuk është e disponueshme.',
    de: 'Die gewählte Versandart ist nicht verfügbar.',
    sr: 'Izabrani način dostave nije dostupan.',
  },
  'shippingMethod.notFound': {
    en: 'Shipping method not found.',
    sq: 'Mënyra e dërgesës nuk u gjet.',
    de: 'Versandart nicht gefunden.',
    sr: 'Način dostave nije pronađen.',
  },
  'paymentMethod.notFound': {
    en: 'Payment method not found.',
    sq: 'Mënyra e pagesës nuk u gjet.',
    de: 'Zahlungsart nicht gefunden.',
    sr: 'Način plaćanja nije pronađen.',
  },
  'taxRule.notFound': {
    en: 'Tax rule not found.',
    sq: 'Rregulli i tatimit nuk u gjet.',
    de: 'Steuerregel nicht gefunden.',
    sr: 'Poresko pravilo nije pronađeno.',
  },
  'address.notFound': {
    en: 'Address not found.',
    sq: 'Adresa nuk u gjet.',
    de: 'Adresse nicht gefunden.',
    sr: 'Adresa nije pronađena.',
  },

  // People, roles and devices.
  'customer.notFound': {
    en: 'Customer not found.',
    sq: 'Klienti nuk u gjet.',
    de: 'Kunde nicht gefunden.',
    sr: 'Kupac nije pronađen.',
  },
  'user.notFound': {
    en: 'User not found.',
    sq: 'Përdoruesi nuk u gjet.',
    de: 'Benutzer nicht gefunden.',
    sr: 'Korisnik nije pronađen.',
  },
  'user.cannotRemoveOwnPermission': {
    en: 'You cannot remove your own permission to manage permissions.',
    sq: 'Nuk mund ta hiqni lejen tuaj për menaxhimin e lejeve.',
    de: 'Sie können Ihre eigene Berechtigung zur Verwaltung von Berechtigungen nicht entfernen.',
    sr: 'Ne možete ukloniti sopstvenu dozvolu za upravljanje dozvolama.',
  },
  'user.cannotDeactivateSelf': {
    en: 'You cannot suspend or deactivate your own account.',
    sq: 'Nuk mund ta pezulloni ose çaktivizoni llogarinë tuaj.',
    de: 'Sie können Ihr eigenes Konto nicht sperren oder deaktivieren.',
    sr: 'Ne možete suspendovati ili deaktivirati sopstveni nalog.',
  },
  'role.notFound': {
    en: 'Role not found.',
    sq: 'Roli nuk u gjet.',
    de: 'Rolle nicht gefunden.',
    sr: 'Uloga nije pronađena.',
  },
  'role.invalid': {
    en: 'The selected role does not exist.',
    sq: 'Roli i zgjedhur nuk ekziston.',
    de: 'Die ausgewählte Rolle existiert nicht.',
    sr: 'Izabrana uloga ne postoji.',
  },
  'role.systemRename': {
    en: 'System roles cannot be renamed.',
    sq: 'Rolet e sistemit nuk mund të riemërtohen.',
    de: 'Systemrollen können nicht umbenannt werden.',
    sr: 'Sistemske uloge ne mogu se preimenovati.',
  },
  'role.systemDelete': {
    en: 'System roles cannot be deleted.',
    sq: 'Rolet e sistemit nuk mund të fshihen.',
    de: 'Systemrollen können nicht gelöscht werden.',
    sr: 'Sistemske uloge ne mogu se obrisati.',
  },
  'role.inUse': {
    en: 'Role is assigned to users.',
    sq: 'Roli u është caktuar përdoruesve.',
    de: 'Die Rolle ist Benutzern zugewiesen.',
    sr: 'Uloga je dodeljena korisnicima.',
  },
  'notification.notFound': {
    en: 'Notification not found.',
    sq: 'Njoftimi nuk u gjet.',
    de: 'Benachrichtigung nicht gefunden.',
    sr: 'Obaveštenje nije pronađeno.',
  },
  'push.invalidToken': {
    en: 'token must be an Expo push token.',
    sq: 'Tokeni duhet të jetë një token njoftimesh Expo.',
    de: 'Das Token muss ein Expo-Push-Token sein.',
    sr: 'Token mora biti Expo push token.',
  },
  'lookup.nothingFound': {
    en: 'Nothing found for "{code}".',
    sq: 'Asgjë nuk u gjet për "{code}".',
    de: 'Für „{code}“ wurde nichts gefunden.',
    sr: 'Ništa nije pronađeno za „{code}“.',
  },

  // Notifications (in-app inbox and push). Customer ones speak informally,
  // like the app. Keys are `notify.<key>.title` / `.body`; see notifications.ts.
  'notify.orderReceived.title': {
    en: 'Order received',
    sq: 'Porosia u pranua',
    de: 'Bestellung erhalten',
    sr: 'Porudžbina primljena',
  },
  'notify.orderReceived.body': {
    en: 'We have received your order {number}.',
    sq: 'E kemi pranuar porosinë tënde {number}.',
    de: 'Wir haben deine Bestellung {number} erhalten.',
    sr: 'Primili smo tvoju porudžbinu {number}.',
  },
  'notify.orderConfirmed.title': {
    en: 'Order confirmed',
    sq: 'Porosia u konfirmua',
    de: 'Bestellung bestätigt',
    sr: 'Porudžbina potvrđena',
  },
  'notify.orderConfirmed.body': {
    en: 'Your order {number} is being prepared.',
    sq: 'Porosia jote {number} po përgatitet.',
    de: 'Deine Bestellung {number} wird vorbereitet.',
    sr: 'Tvoja porudžbina {number} se priprema.',
  },
  'notify.orderShipped.title': {
    en: 'Order shipped',
    sq: 'Porosia u nis',
    de: 'Bestellung versandt',
    sr: 'Porudžbina poslata',
  },
  'notify.orderShipped.body': {
    en: 'Your order {number} is on its way.',
    sq: 'Porosia jote {number} është në rrugë.',
    de: 'Deine Bestellung {number} ist unterwegs.',
    sr: 'Tvoja porudžbina {number} je na putu.',
  },
  'notify.orderDelivered.title': {
    en: 'Order delivered',
    sq: 'Porosia u dorëzua',
    de: 'Bestellung zugestellt',
    sr: 'Porudžbina isporučena',
  },
  'notify.orderDelivered.body': {
    en: 'Your order {number} has been delivered.',
    sq: 'Porosia jote {number} është dorëzuar.',
    de: 'Deine Bestellung {number} wurde zugestellt.',
    sr: 'Tvoja porudžbina {number} je isporučena.',
  },
  'notify.orderCancelled.title': {
    en: 'Order cancelled',
    sq: 'Porosia u anulua',
    de: 'Bestellung storniert',
    sr: 'Porudžbina otkazana',
  },
  'notify.orderCancelled.body': {
    en: 'Your order {number} has been cancelled.',
    sq: 'Porosia jote {number} është anuluar.',
    de: 'Deine Bestellung {number} wurde storniert.',
    sr: 'Tvoja porudžbina {number} je otkazana.',
  },
  'notify.orderRefunded.title': {
    en: 'Order refunded',
    sq: 'Porosia u rimbursua',
    de: 'Bestellung erstattet',
    sr: 'Porudžbina refundirana',
  },
  'notify.orderRefunded.body': {
    en: 'A refund for order {number} has been issued.',
    sq: 'Rimbursimi për porosinë {number} është kryer.',
    de: 'Für die Bestellung {number} wurde eine Erstattung veranlasst.',
    sr: 'Povraćaj novca za porudžbinu {number} je izvršen.',
  },
  'notify.newOrder.title': {
    en: 'New order',
    sq: 'Porosi e re',
    de: 'Neue Bestellung',
    sr: 'Nova porudžbina',
  },
  'notify.newOrder.body': {
    en: 'Order {number} is waiting to be packed. Items: {count}.',
    sq: 'Porosia {number} pret të paketohet. Artikuj: {count}.',
    de: 'Bestellung {number} wartet auf das Verpacken. Artikel: {count}.',
    sr: 'Porudžbina {number} čeka pakovanje. Stavki: {count}.',
  },
  'notify.refundRequest.title': {
    en: 'Refund request',
    sq: 'Kërkesë për rimbursim',
    de: 'Erstattungsanfrage',
    sr: 'Zahtev za povraćaj novca',
  },
  'notify.refundRequest.body': {
    en: 'Order {number}: {reason}',
    sq: 'Porosia {number}: {reason}',
    de: 'Bestellung {number}: {reason}',
    sr: 'Porudžbina {number}: {reason}',
  },
  'notify.lowStock.title': {
    en: 'Low stock',
    sq: 'Stok i ulët',
    de: 'Niedriger Bestand',
    sr: 'Niske zalihe',
  },
  'notify.lowStock.body': {
    en: '{name}: {count} left.',
    sq: '{name}: kanë mbetur {count}.',
    de: '{name}: noch {count} übrig.',
    sr: '{name}: preostalo {count}.',
  },
  'notify.outOfStock.title': {
    en: 'Out of stock',
    sq: 'Pa stok',
    de: 'Nicht vorrätig',
    sr: 'Nema na stanju',
  },
  'notify.outOfStock.body': {
    en: '{name} is out of stock.',
    sq: '{name} nuk ka më në stok.',
    de: '{name} ist nicht mehr vorrätig.',
    sr: '{name} više nema na stanju.',
  },
  'notify.paymentReceived.title': {
    en: 'Payment received',
    sq: 'Pagesa u pranua',
    de: 'Zahlung erhalten',
    sr: 'Uplata primljena',
  },
  'notify.paymentReceived.body': {
    en: 'We have received your payment for order {number}.',
    sq: 'E kemi pranuar pagesën tënde për porosinë {number}.',
    de: 'Wir haben deine Zahlung für die Bestellung {number} erhalten.',
    sr: 'Primili smo tvoju uplatu za porudžbinu {number}.',
  },
  'notify.paymentFailed.title': {
    en: 'Payment failed',
    sq: 'Pagesa dështoi',
    de: 'Zahlung fehlgeschlagen',
    sr: 'Plaćanje nije uspelo',
  },
  'notify.paymentFailed.body': {
    en: 'Order {number}: the card payment of {amount} failed. {reason}',
    sq: 'Porosia {number}: pagesa me kartelë prej {amount} dështoi. {reason}',
    de: 'Bestellung {number}: Die Kartenzahlung über {amount} ist fehlgeschlagen. {reason}',
    sr: 'Porudžbina {number}: plaćanje karticom od {amount} nije uspelo. {reason}',
  },

  // Account emails (password reset, email confirmation). Formal, like the
  // order confirmation. {store} is the store name.
  'email.greeting': {
    en: 'Hello {name},',
    sq: 'Përshëndetje {name},',
    de: 'Hallo {name},',
    sr: 'Zdravo {name},',
  },
  'email.greetingNoName': {
    en: 'Hello,',
    sq: 'Përshëndetje,',
    de: 'Hallo,',
    sr: 'Zdravo,',
  },
  'email.reset.subject': {
    en: 'Reset your {store} password',
    sq: 'Rivendosni fjalëkalimin tuaj në {store}',
    de: 'Passwort für {store} zurücksetzen',
    sr: 'Resetujte lozinku za {store}',
  },
  'email.reset.intro': {
    en: 'We received a request to reset the password of your {store} account. Enter this code in the app:',
    sq: 'Morëm një kërkesë për të rivendosur fjalëkalimin e llogarisë suaj në {store}. Shkruani këtë kod në aplikacion:',
    de: 'Wir haben eine Anfrage erhalten, das Passwort Ihres {store}-Kontos zurückzusetzen. Geben Sie diesen Code in der App ein:',
    sr: 'Primili smo zahtev za resetovanje lozinke vašeg {store} naloga. Unesite ovaj kod u aplikaciji:',
  },
  'email.reset.button': {
    en: 'Reset password',
    sq: 'Rivendos fjalëkalimin',
    de: 'Passwort zurücksetzen',
    sr: 'Resetuj lozinku',
  },
  'email.reset.ignore': {
    en: 'If you did not ask for this, you can ignore this email. Your password stays the same.',
    sq: 'Nëse nuk e keni kërkuar këtë, mund ta injoroni këtë email. Fjalëkalimi juaj mbetet i njëjtë.',
    de: 'Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren. Ihr Passwort bleibt unverändert.',
    sr: 'Ako niste vi poslali zahtev, zanemarite ovaj email. Vaša lozinka ostaje ista.',
  },
  'email.verify.subject': {
    en: 'Confirm your email for {store}',
    sq: 'Konfirmoni email-in tuaj për {store}',
    de: 'Bestätigen Sie Ihre E-Mail-Adresse für {store}',
    sr: 'Potvrdite svoj email za {store}',
  },
  'email.verify.intro': {
    en: 'Welcome to {store}! Enter this code in the app to confirm your email address:',
    sq: 'Mirë se vini në {store}! Shkruani këtë kod në aplikacion për të konfirmuar adresën tuaj të email-it:',
    de: 'Willkommen bei {store}! Geben Sie diesen Code in der App ein, um Ihre E-Mail-Adresse zu bestätigen:',
    sr: 'Dobro došli u {store}! Unesite ovaj kod u aplikaciji da biste potvrdili svoju email adresu:',
  },
  'email.verify.button': {
    en: 'Confirm email',
    sq: 'Konfirmo email-in',
    de: 'E-Mail bestätigen',
    sr: 'Potvrdi email',
  },
  'email.verify.ignore': {
    en: 'If you did not create an account, you can ignore this email.',
    sq: 'Nëse nuk keni krijuar llogari, mund ta injoroni këtë email.',
    de: 'Wenn Sie kein Konto erstellt haben, können Sie diese E-Mail ignorieren.',
    sr: 'Ako niste napravili nalog, zanemarite ovaj email.',
  },
  'email.orTap': {
    en: 'Or open this email on your phone and tap the button:',
    sq: 'Ose hapeni këtë email në telefon dhe prekni butonin:',
    de: 'Oder öffnen Sie diese E-Mail auf Ihrem Telefon und tippen Sie auf die Schaltfläche:',
    sr: 'Ili otvorite ovaj email na telefonu i dodirnite dugme:',
  },
  'email.expiry': {
    en: 'The code and the button work once and expire in {minutes} minutes.',
    sq: 'Kodi dhe butoni funksionojnë një herë dhe skadojnë pas {minutes} minutash.',
    de: 'Code und Schaltfläche funktionieren einmal und laufen in {minutes} Minuten ab.',
    sr: 'Kod i dugme rade jednom i ističu za {minutes} minuta.',
  },
  'email.expiryHours': {
    en: 'The code and the button work once and expire in {hours} hours.',
    sq: 'Kodi dhe butoni funksionojnë një herë dhe skadojnë pas {hours} orësh.',
    de: 'Code und Schaltfläche funktionieren einmal und laufen in {hours} Stunden ab.',
    sr: 'Kod i dugme rade jednom i ističu za {hours} sati.',
  },
  'email.signOff': {
    en: 'The {store} team',
    sq: 'Ekipi i {store}',
    de: 'Ihr {store}-Team',
    sr: 'Tim {store}',
  },

  // Field validation (class-validator). {field} is the request field's path.
  'validation.required': {
    en: '{field} is required.',
    sq: '{field} është i detyrueshëm.',
    de: '{field} ist erforderlich.',
    sr: '{field} je obavezno polje.',
  },
  'validation.invalid': {
    en: '{field} is invalid.',
    sq: '{field} nuk është i vlefshëm.',
    de: '{field} ist ungültig.',
    sr: '{field} nije ispravno.',
  },
  'validation.isString': {
    en: '{field} must be text.',
    sq: '{field} duhet të jetë tekst.',
    de: '{field} muss ein Text sein.',
    sr: '{field} mora biti tekst.',
  },
  'validation.minLength': {
    en: '{field} must be at least {min} characters long.',
    sq: '{field} duhet të ketë të paktën {min} karaktere.',
    de: '{field} muss mindestens {min} Zeichen lang sein.',
    sr: '{field} mora imati najmanje {min} karaktera.',
  },
  'validation.maxLength': {
    en: '{field} must be at most {max} characters long.',
    sq: '{field} duhet të ketë më së shumti {max} karaktere.',
    de: '{field} darf höchstens {max} Zeichen lang sein.',
    sr: '{field} može imati najviše {max} karaktera.',
  },
  'validation.isUuid': {
    en: '{field} must be a valid ID.',
    sq: '{field} duhet të jetë një ID e vlefshme.',
    de: '{field} muss eine gültige ID sein.',
    sr: '{field} mora biti ispravan ID.',
  },
  'validation.isBoolean': {
    en: '{field} must be true or false.',
    sq: '{field} duhet të jetë po ose jo.',
    de: '{field} muss wahr oder falsch sein.',
    sr: '{field} mora biti tačno ili netačno.',
  },
  'validation.min': {
    en: '{field} must be at least {min}.',
    sq: '{field} duhet të jetë të paktën {min}.',
    de: '{field} muss mindestens {min} sein.',
    sr: '{field} mora biti najmanje {min}.',
  },
  'validation.max': {
    en: '{field} must be at most {max}.',
    sq: '{field} duhet të jetë më së shumti {max}.',
    de: '{field} darf höchstens {max} sein.',
    sr: '{field} može biti najviše {max}.',
  },
  'validation.isIn': {
    en: '{field} must be one of: {values}.',
    sq: '{field} duhet të jetë një nga: {values}.',
    de: '{field} muss einer der folgenden Werte sein: {values}.',
    sr: '{field} mora biti jedno od: {values}.',
  },
  'validation.isInt': {
    en: '{field} must be a whole number.',
    sq: '{field} duhet të jetë numër i plotë.',
    de: '{field} muss eine ganze Zahl sein.',
    sr: '{field} mora biti ceo broj.',
  },
  'validation.isNumber': {
    en: '{field} must be a number.',
    sq: '{field} duhet të jetë numër.',
    de: '{field} muss eine Zahl sein.',
    sr: '{field} mora biti broj.',
  },
  'validation.isEmail': {
    en: '{field} must be a valid email address.',
    sq: '{field} duhet të jetë një adresë email e vlefshme.',
    de: '{field} muss eine gültige E-Mail-Adresse sein.',
    sr: '{field} mora biti ispravna email adresa.',
  },
  'validation.isObject': {
    en: '{field} must be an object.',
    sq: '{field} duhet të jetë objekt.',
    de: '{field} muss ein Objekt sein.',
    sr: '{field} mora biti objekat.',
  },
  'validation.isArray': {
    en: '{field} must be a list.',
    sq: '{field} duhet të jetë listë.',
    de: '{field} muss eine Liste sein.',
    sr: '{field} mora biti lista.',
  },
  'validation.isUrl': {
    en: '{field} must be a valid URL.',
    sq: '{field} duhet të jetë një URL e vlefshme.',
    de: '{field} muss eine gültige URL sein.',
    sr: '{field} mora biti ispravan URL.',
  },
  'validation.isDateString': {
    en: '{field} must be a valid date.',
    sq: '{field} duhet të jetë një datë e vlefshme.',
    de: '{field} muss ein gültiges Datum sein.',
    sr: '{field} mora biti ispravan datum.',
  },
  'validation.arrayMaxSize': {
    en: '{field} may contain at most {max} items.',
    sq: '{field} mund të ketë më së shumti {max} elemente.',
    de: '{field} darf höchstens {max} Einträge enthalten.',
    sr: '{field} može sadržati najviše {max} stavki.',
  },
  'validation.arrayNotEmpty': {
    en: '{field} must not be empty.',
    sq: '{field} nuk duhet të jetë bosh.',
    de: '{field} darf nicht leer sein.',
    sr: '{field} ne sme biti prazno.',
  },
  'validation.notEquals': {
    en: '{field} has a value that is not allowed.',
    sq: '{field} ka një vlerë që nuk lejohet.',
    de: '{field} hat einen unzulässigen Wert.',
    sr: '{field} ima nedozvoljenu vrednost.',
  },
  'validation.matches': {
    en: '{field} has an invalid format.',
    sq: '{field} ka format të pavlefshëm.',
    de: '{field} hat ein ungültiges Format.',
    sr: '{field} ima neispravan format.',
  },
  'validation.warehouseCode': {
    en: 'code may only contain letters, digits, - and _ (max 32).',
    sq: 'Kodi mund të përmbajë vetëm shkronja, shifra, - dhe _ (deri në 32).',
    de: 'Der Code darf nur Buchstaben, Ziffern, - und _ enthalten (max. 32).',
    sr: 'Kod može sadržati samo slova, cifre, - i _ (najviše 32).',
  },
  ...FEATURE_MESSAGES,
} satisfies Record<string, Copy>;

export type MessageKey = keyof typeof MESSAGES;

export const isMessageKey = (value: unknown): value is MessageKey =>
  typeof value === 'string' && Object.hasOwn(MESSAGES, value);

# Store listing

Texts and answers for Google Play and the App Store. The pictures are drawn from the app itself, with an invented team:

```sh
cd mobile
PANOK_STORE_PICTURES=../store/shots flutter test test/store_test.dart
```

| | |
|---|---|
| App ID | `dev.yesil.panok` |
| App Store Connect | Apple ID 6853433162 |
| Name | Panok |
| Default language | Turkish; also English (US) |
| Category | Business (App Store secondary: Productivity) |
| Price | Free, no ads, no purchases |
| Website | https://panok.ewaverim.com |
| Privacy | https://panok.ewaverim.com/privacy (`?lang=tr`, `?lang=en`) |
| Account deletion | https://panok.ewaverim.com/privacy#delete |
| Support | https://panok.ewaverim.com/privacy#contact |
| Contact | info@ewaverim.com |

## Turkish

### Short description (Play, 80)

```text
Ekibinizin işleri tek panoda. Hesapsız da çalışır, giriş yapınca eşitlenir.
```

### Subtitle (App Store, 30)

```text
Ekip işleri tek panoda
```

### Promotional text (App Store, 170)

```text
Hesap açmadan başlayın, kartlarınız telefonda kalsın. Ekibinizle çalışmak istediğinizde giriş yapın; yazdıklarınız hesabınıza taşınır.
```

### Keywords (App Store, 100 bytes)

```text
pano,kart,ekip,kanban,saha,takip,proje,plan,ziyaret,teklif,liste,todo,ajanda
```

### Description (4000)

```text
Panok, ekibin işlerini kart olarak panolarda tutar. Hangi iş planda, hangisi bekliyor, hangisi bitti; açtığınız anda görürsünüz.

Belediye ziyareti, saha ölçümü, teklif, sunum, yazılım işi ya da bir telefon araması: hepsi aynı düzende ilerler.

HESAPSIZ BAŞLAYIN
Uygulamayı giriş yapmadan kullanabilirsiniz. Kartlarınız telefonunuzda kalır. İsterseniz sonra giriş yapın; yazdıklarınız hesabınıza taşınır ve diğer cihazlarınızda da görünür.

İKİ BAKIŞ
• Yapıyorum: bugün ve bu hafta sizi bekleyen işler
• Takip ediyorum: geciken, sahipsiz kalan ya da günlerdir kımıldamayan işler en üstte

HER ŞEY KARTTA
• Açıklama, alt işler, yorumlar
• Fotoğraf ve dosyalar
• Tarih ve hatırlatma
• Kimin ne zaman ne yaptığını gösteren geçmiş

SAHADA
• Kurumu ve ilgili kişiyi karttan arayın
• Yol tarifini tek dokunuşla açın
• Bağlantı yokken de yazın; internet gelince gönderilir

EKİPLE
• Kartı sürükleyin, durumu herkes görsün
• Birini yorumda anın ya da işi ona atayın
• Birden çok çalışma alanı ve hesap kullanın

Açık ve koyu tema vardır. Arayüz Türkçe ve İngilizcedir. Reklam ve kullanım takibi yoktur.

Hesaplar davetle açılır. Ekibinizin yöneticisi sizi davet eder. Panok açık kaynaklıdır (GPL-3.0); isteyen kendi sunucusunda çalıştırabilir.
```

### Release notes

```text
• Olaylar: çalışma alanında olanları tarihe, kişiye, panoya ve türe göre süzün, içinde arayın
• Gün, hafta, ay ve yıl sonu özetleri
• Hangi bildirimi nereden alacağınızı siz seçin; art arda yapılanlar tek bildirimde toplanır
• Durumu karttaki menüden, isterseniz bir yorumla değiştirin
• Ana sayfada Bitenler, kartlarda bağlantı paylaşma
```

## English

### Short description (Play, 80)

```text
Your team's jobs on one board. Works without an account, syncs when you sign in.
```

### Subtitle (App Store, 30)

```text
Your team's jobs on one board
```

### Promotional text (App Store, 170)

```text
Start without an account and keep your cards on the phone. When you want to work with your team, sign in and your cards move to your account.
```

### Keywords (App Store, 100 bytes)

```text
kanban,card,task,field,work,project,plan,visit,offer,list,todo,follow,tracker,organizer
```

### Description (4000)

```text
Panok keeps your team's jobs as cards on boards. Open it and see what is planned, what is waiting and what is done.

A client visit, a site survey, an offer, a presentation, software work or a phone call: they all move the same way.

START WITHOUT AN ACCOUNT
You can use the app without signing in. Your cards stay on your phone. Sign in later if you like: your cards move to your account and appear on your other devices.

TWO VIEWS
• Doing: the jobs waiting for you today and this week
• Following: jobs that are late, have no owner or have not moved for days come first

EVERYTHING ON THE CARD
• Description, subtasks and comments
• Photos and files
• Date and reminder
• A history of who did what and when

IN THE FIELD
• Call the institution or the contact from the card
• Open directions with one tap
• Write without a connection; it is sent when you are back online

WITH YOUR TEAM
• Drag a card and everyone sees its state
• Mention someone in a comment or assign the job to them
• Use several workspaces and accounts

Light and dark themes. The interface is in Turkish and English. No ads, no usage tracking.

Accounts are by invitation from an admin on your team. Panok is open source (GPL-3.0), and you can run it on your own server.
```

### Release notes

```text
• Events: filter what happened in the workspace by date, person, board and kind, and search in it
• Summaries at the end of the day, week, month and year
• Choose what you hear of and where; changes made in a row come as one notification
• Change a card's status from its menu, with a comment if you like
• Finished work on the home page, and links to share a card
```

## Review notes (App Store, and "App access" on Play)

```text
No account is needed to review the app. On the first screen tap "Use without an account" ("Girişsiz kullan"). Boards, cards, subtasks, comments, photos, files, dates and institutions all work on the device.

Signing in is only for sharing with a team and syncing between devices. Accounts are created by invitation from a team admin, not in the app. A signed-in person can delete their account in Settings > Delete account.

The camera and photo library are used only when the person adds a picture to a card.
```

## Google Play answers

| Question | Answer |
|---|---|
| App access | Some parts are restricted (team sync needs an account). Give the test account: `TEST_EMAIL` and `TEST_PASSWORD` in the server's environment |
| Ads | No |
| Target age | 18 and over; not designed for children |
| Content rating | All other app types. No violence, sexual content, language, drugs or gambling. People can exchange content: yes, only inside their own team. Location sharing: no. Purchases: no |
| News, health, finance, government app | No |
| Advertising ID | Not used |

### Data safety

Collected only when someone signs in. Nothing is shared with third parties for their own use. All of it is encrypted in transit, and people can ask for deletion (in the app, on the website or by email). The purpose is app functionality; account management as well for name and email.

| Type | Collected | Optional |
|---|---|---|
| Name, email address | Yes | Yes, the app works without an account |
| User IDs | Yes | Yes |
| Phone number, address, other information (contacts of institutions someone writes down) | Yes | Yes |
| Photos, files and documents | Yes | Yes |
| Other user-generated content (cards, comments) | Yes | Yes |
| Device or other IDs (notification token) | Yes, when phone notifications are on | Yes |
| Location, address book, messages, browsing, health, financial data, analytics, crash logs | No | |

## App Store answers

| Question | Answer |
|---|---|
| Age rating | "Messaging and Chat": Yes (team members comment and mention each other). Everything else "None" / "No"; user-generated content stays inside a private team. Result: 4+ |
| Encryption | Uses only the system's standard HTTPS: exempt |
| Content rights | No third-party content |
| Sign-in required for review | No |
| Tracking | No |
| Data linked to the person, for app functionality | Name, email address, phone number, physical address, photos, other user content, user ID, device ID |
| Copyright | 2026 Solid Electron Kontrol Teknolojileri San. Tic. A.Ş. |
| Devices | iPhone and iPad. Wide screens show the menu on the left, more board columns and two-column pages |
| Pictures | iPhone: 1206 × 2622 (medium display), used for every iPhone size. iPad: 2064 × 2752 (13-inch), used for every iPad size |
| Release | Automatic, after approval |

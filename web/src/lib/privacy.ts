import type { Locale } from "./describe";

type Words = { title: string; description: string; updated: string; other: string; otherLang: Locale; intro: (operator: string) => string; parts: { id: string; title: string; text: string[] }[]; contact: string; ask: (operator: string) => string };

/** What the code really does. Change it together with the code: what is stored, where it is sent, how long it is kept. */
export const PRIVACY: Record<Locale, Words> = {
  tr: {
    title: "Gizlilik", description: "Panok hangi bilgileri saklar, kimlerle paylaşır, nasıl silinir.", updated: "Son güncelleme: 29 Aralık 2026", other: "English", otherLang: "en",
    intro: (operator) => `Bu sayfa Panok'un web sitesi ile Android ve iPhone uygulamalarında hangi bilgilerin saklandığını anlatır. Bu sunucuyu ${operator} işletir. Panok'ta reklam ve kullanım takibi yoktur; bilgileriniz satılmaz.`,
    parts: [
      { id: "phone", title: "Girişsiz kullanım", text: [
        "Telefon uygulamasını hesap açmadan kullanırsanız kartlar, kurumlar, kişiler ve dosyalar yalnızca telefonunuzda durur. Bize ulaşmaz.",
        "Telefonunuzda yedekleme açıksa bu kayıtlar Google ya da Apple hesabınızın telefon yedeğine girebilir. O yedeği siz yönetirsiniz.",
        "Uygulamayı kaldırdığınızda telefondaki kayıtlar da silinir. Giriş yaptığınızda ise hesabınıza taşınır ve sunucuda saklanır.",
      ] },
      { id: "account", title: "Hesapla kullanım", text: [
        "Hesabınız için adınız, e-posta adresiniz ve tercihleriniz saklanır. Şifreniz okunamayacak biçimde, özeti alınarak tutulur.",
        "Yazdığınız içerik saklanır: kartlar, açıklamalar, alt işler, yorumlar, dosyalar ve fotoğraflar, tarihler, kart geçmişi, kurumlar ile kişilerin adı, telefonu, e-postası ve adresi. Bunları o çalışma alanındaki ekip arkadaşlarınız görür.",
        "Oturumunuz için tarayıcı ya da cihaz türü ile süre bilgisi tutulur. Art arda şifre denemelerini durdurmak için IP adresiniz kısa süreyle kaydedilir.",
        "Web sitesi yalnızca gerekli çerezleri kullanır: oturumunuz ve seçtiğiniz dil.",
      ] },
      { id: "permissions", title: "Telefon izinleri", text: [
        "Kamera ve fotoğraflar yalnızca siz karta fotoğraf eklerken kullanılır. Bildirim izni atama, anma ve hatırlatmaları göstermek içindir. Uygulama konumunuzu ve rehberinizi okumaz.",
      ] },
      { id: "others", title: "Başka hizmetler", text: [
        "Telefon bildirimleri açıksa Google Firebase'e cihazınızın bildirim numarası ile bildirimin metni gider. iPhone'da bildirim Apple üzerinden iletilir.",
        "Davet, şifre yenileme ve bildirim e-postaları Resend üzerinden gönderilir. Resend adresinizi ve e-postanın içeriğini görür.",
        "Yapay zekâ kapalı gelir. Çalışma alanının yöneticisi kendi anahtarıyla Anthropic, OpenAI ya da Hugging Face'i bağlarsa, sorulan soru ve yanıt için gereken kartlar o hizmete gönderilir.",
        "Yasa gerektirmedikçe bilgileriniz bunların dışında kimseyle paylaşılmaz. Bu hizmetler bilgileri Türkiye dışında işleyebilir.",
      ] },
      { id: "delete", title: "Saklama ve silme", text: [
        "İçerik, siz silene kadar saklanır. Bildirimler 90 gün sonra silinir.",
        "Hesabınızı web sitesinde Ayarlar › Profil, telefonda Ayarlar bölümündeki “Hesabı sil” ile kendiniz silebilirsiniz. Hesabınız, oturumlarınız ve yalnızca sizin olduğunuz çalışma alanları dosyalarıyla birlikte hemen silinir.",
        "Ortak çalışma alanlarına yazdığınız kartlar, yorumlar ve dosyalar ekipte kalır, hesabınızla bağı kaldırılır. Bir metnin içinde geçen adınız silinmez; bunun için bize yazın.",
        "Silinen bilgiler, sunucu yedekleri silinene kadar o yedeklerde kalabilir.",
      ] },
      { id: "safety", title: "Güvenlik", text: ["Bağlantı şifrelidir (HTTPS). Yapay zekâ anahtarları şifreli saklanır. Dosyalar yalnızca o çalışma alanının üyelerine açılır."] },
      { id: "rights", title: "Haklarınız", text: ["6698 sayılı Kanun (KVKK) ve geçerliyse GDPR kapsamında bilgilerinizin bir kopyasını, düzeltilmesini ya da silinmesini isteyebilirsiniz. Panok iş içindir, 18 yaşından küçüklere yönelik değildir."] },
    ],
    contact: "İletişim ve destek", ask: (operator) => `Sorularınız ve silme istekleriniz için ${operator}`,
  },
  en: {
    title: "Privacy", description: "What Panok stores, who it is shared with, and how to delete it.", updated: "Last updated: 29 December 2026", other: "Türkçe", otherLang: "tr",
    intro: (operator) => `This page explains what is stored when you use the Panok website and the Android and iPhone apps. This server is run by ${operator}. Panok has no ads and no usage tracking, and your information is not sold.`,
    parts: [
      { id: "phone", title: "Without an account", text: [
        "If you use the phone app without an account, your cards, institutions, contacts and files stay on your phone. They do not reach us.",
        "If backup is on, these records may be part of the phone backup in your Google or Apple account. You control that backup.",
        "Removing the app removes the records on the phone. If you sign in, they move to your account and are stored on the server.",
      ] },
      { id: "account", title: "With an account", text: [
        "For your account we store your name, email address and preferences. Your password is kept only as a hash that cannot be read back.",
        "We store what you write: cards, descriptions, subtasks, comments, files and photos, dates, card history, institutions, and the name, phone, email and address of contacts. Your teammates in that workspace can see it.",
        "For your session we keep the browser or device type and when it expires. Your IP address is recorded for a short time to stop repeated password attempts.",
        "The website uses only the cookies it needs: your session and the language you picked.",
      ] },
      { id: "permissions", title: "Phone permissions", text: [
        "The camera and photos are used only when you add a photo to a card. The notification permission is for assignments, mentions and reminders. The app does not read your location or your address book.",
      ] },
      { id: "others", title: "Other services", text: [
        "If phone notifications are on, Google Firebase receives your device's notification token and the text of the notification. On iPhone, Apple delivers it.",
        "Invitations, password resets and notification emails are sent through Resend, which sees your address and the content of the email.",
        "AI is off by default. If a workspace admin connects Anthropic, OpenAI or Hugging Face with their own key, the question asked and the cards needed to answer it are sent to that service.",
        "Beyond these, your information is shared with nobody unless the law requires it. These services may process it outside Türkiye.",
      ] },
      { id: "delete", title: "Keeping and deleting", text: [
        "Content is kept until you delete it. Notifications are deleted after 90 days.",
        "You can delete your account yourself with “Delete account”, under Settings › Profile on the website or in Settings on the phone. Your account, your sessions and the workspaces only you are in are deleted at once, with their files.",
        "Cards, comments and files you added to shared workspaces stay with the team, no longer linked to your account. Your name inside a text is not removed; write to us for that.",
        "Deleted information may remain in server backups until those backups are deleted.",
      ] },
      { id: "safety", title: "Security", text: ["The connection is encrypted (HTTPS). AI keys are stored encrypted. Files open only for members of their workspace."] },
      { id: "rights", title: "Your rights", text: ["Under Turkish law no. 6698 (KVKK) and, where it applies, the GDPR, you can ask for a copy of your information, its correction or its deletion. Panok is for work and is not directed at people under 18."] },
    ],
    contact: "Contact and support", ask: (operator) => `For questions and deletion requests, write to ${operator}`,
  },
};

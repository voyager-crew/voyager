# Instalación

::: info Noticias
🍎 **¡La extensión nativa de Safari ya está disponible!** Es completamente gratuita y se puede instalar con un solo clic.
:::

Elige tu camino.

> ⚠️ El Gestor de Prompts es la única función compatible con Gemini™ para Empresas.

## 1. Tiendas Oficiales (Recomendado)

La forma más sencilla de empezar. Las actualizaciones son automáticas.

**Chrome / Edge / Brave / Opera / Vivaldi:**

[<img src="https://img.shields.io/badge/Chrome_Web_Store-Ir_a_descargar-4285F4?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Instalar desde Chrome Web Store" height="40"/>](https://chromewebstore.google.com/detail/iifacdnjakkhjjiengaffnegbndgingi?utm_source=github&utm_medium=docs&utm_campaign=organic_growth&utm_content=es)

**Microsoft Edge:**

[<img src="https://img.shields.io/badge/Microsoft_Edge-Ir_a_descargar-0078D7?style=for-the-badge&logo=microsoft-edge&logoColor=white" alt="Instalar desde Microsoft Edge Add-ons" height="40"/>](https://microsoftedge.microsoft.com/addons/detail/voyager/gibmkggjijalcjinbdhcpklodjkhhlne)

> **Usuarios de Edge:** Voyager seguirá manteniendo y publicando la versión de [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/voyager/gibmkggjijalcjinbdhcpklodjkhhlne) para quienes necesitan Edge en móvil o tablet. Si la revisión se retrasa, siguen disponibles Chrome Web Store y los paquetes manuales de GitHub.

**Firefox:**

[<img src="https://img.shields.io/badge/Firefox_Add--ons-Ir_a_descargar-FF7139?style=for-the-badge&logo=firefox&logoColor=white" alt="Instalar desde Firefox Add-ons" height="40"/>](https://addons.mozilla.org/firefox/addon/gemini-voyager/)

> 📱 **Android** (Firefox para Android, Edge y otros): todos los complementos funcionan también en el móvil. La sincronización con Google Drive no está disponible en Firefox para Android, que no puede iniciar sesión en Google.

## 2. Manual (Versión más reciente)

Las revisiones de la tienda son lentas. Si quieres las últimas funciones, toma este camino.

**Chrome / Edge / Brave / Opera:**

1. Ve a [GitHub Releases](https://github.com/voyager-crew/voyager/releases) y descarga el último `voyager-chrome-vX.Y.Z.zip`.
2. Descomprímelo.
3. Abre la página de extensiones (`chrome://extensions`).
4. Activa el **Modo de desarrollador** (arriba a la derecha).
5. Haz clic en **Cargar descomprimida** y selecciona la carpeta que acabas de descomprimir.

**Firefox:**

1. Ve a [Releases](https://github.com/voyager-crew/voyager/releases) y descarga el último `voyager-firefox-vX.Y.Z.xpi`.
2. Abre la gestión de complementos (`about:addons`).
3. Arrastra el archivo `.xpi` descargado allí para instalarlo (o haz clic en el engranaje ⚙️ arriba a la derecha -> **Instalar complemento desde archivo**).

> 💡 El archivo XPI está firmado oficialmente por Mozilla y se puede instalar permanentemente en todas las versiones de Firefox.

## 3. Safari (macOS)

¡Safari ahora soporta distribución directa! Descarga la aplicación pre-firmada:

::: warning Actualizar desde `Gemini Voyager.app`
La aplicación contenedora ahora se llama `Voyager.app`. Como macOS no sustituye las aplicaciones cuyo nombre de archivo es distinto, no dejes instaladas las dos copias.

1. En la extensión antigua, abre las pestañas de Gemini y AI Studio que uses y ejecuta **Sincronización en Nube > Subir a la nube**. Si usas los resaltados sincronizados, activa su sincronización antes de subir.
2. Exporta la biblioteca de prompts como archivo JSON local, como copia de seguridad independiente.
3. Cierra Safari y la aplicación contenedora.
4. Mueve `/Applications/Gemini Voyager.app` a la Papelera. No hagas clic en el botón **Desinstalar** de Safari y no borres los datos de extensiones, los datos de sitios web ni los contenedores de Safari.
5. Copia `Voyager.app` en `/Applications`, ábrela una vez y, si Safari te lo pide, activa Voyager.
6. Comprueba tus carpetas, prompts, ajustes y elementos destacados. Si falta algo, usa **Fusionar** o importa el JSON de prompts.

Voyager conserva los identificadores de paquete de la aplicación y de la extensión existentes, así que macOS y Safari siguen reconociendo la misma identidad del producto. Los pasos de copia de seguridad son una precaución para las instalaciones manuales antiguas.
:::

1. Descarga la <SafariDownloadLink>última versión de Safari (.dmg)</SafariDownloadLink>.
2. Abre el archivo y sigue las instrucciones para instalarlo.
3. Haz doble clic para iniciar la aplicación.
4. Activa la extensión en **Preferencias de Safari > Extensiones**.

> 💡 La versión de Safari ahora está firmada directamente para distribución — ¡no necesitas conversión con Xcode!
>
> ✅ **Compatibilidad oficial con Safari**: desde la v1.6.0 se admiten la exportación de imágenes, la sincronización con Google Drive/iCloud, las notificaciones de respuesta y las actualizaciones de Sparkle.

---

_¿Quieres contribuir con código? Desarrolladores, por favor consulten la [Guía de Contribución](https://github.com/voyager-crew/voyager/blob/main/.github/CONTRIBUTING.md)._

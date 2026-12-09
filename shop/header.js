
/* =====================================================
   MORÓN MADRID — HEADER COMPARTIDO
   Encabezado, navegación y categorías
   ===================================================== */

(() => {
  "use strict";

  function renderHeader() {
    const isCatalogPage = Boolean(document.getElementById("catalog"));

    const header = `
      <div class="announcement-bar" style="background-color: #dcd63b;">
        <marquee id="announcement-message">3 cuotas sin interés / descuentos por transferencia / envíos a todo el país /</marquee>
      </div>

      <header class="site-header">

        <div class="header-left">
          <a href="./">inicio</a>
        </div>

        <a href="./" class="logo" aria-label="Morón Madrid">
          <img src="/home/images/sticker.png" alt="morón madrid">
        </a>

        <div class="header-right">
          <div class="nav-group">
            <button class="nav-button" id="info-toggle"
              type="button" aria-expanded="false">
              información <i class="fas fa-angle-down"></i>
            </button>

            <div class="header-dropdown" id="info-dropdown" hidden>
              <a href="nosotros.html">nosotros</a>
              <a href="compras-envios.html">compras / envíos</a>
              <a href="devoluciones.html">devoluciones</a>
            </div>
          </div>

          <a href="#" class="open-contact-modal">contacto</a>

          <a href="#" class="cart-icon" title="Carrito" aria-label="Carrito">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 1.9-1.4L22 8H6"/>
              <circle cx="10" cy="20" r="1"/>
              <circle cx="18" cy="20" r="1"/>
            </svg>
          </a>
        </div>

        <div class="mobile-header">
          <button class="mobile-menu-button" id="mobile-menu-toggle"
            type="button" aria-label="Abrir menú" aria-expanded="false">
            <span></span><span></span><span></span>
          </button>

          <a href="./" class="mobile-logo" aria-label="Morón Madrid">
            <img src="/home/images/sticker.png" alt="morón madrid">
          </a>

          <a href="#" class="cart-icon mobile-cart"
            title="Carrito" aria-label="Carrito">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 1.9-1.4L22 8H6"/>
              <circle cx="10" cy="20" r="1"/>
              <circle cx="18" cy="20" r="1"/>
            </svg>
          </a>
        </div>

      </header>

      <nav class="mobile-panel" id="mobile-panel" hidden>
        <button class="mobile-close" id="mobile-close"
          type="button" aria-label="Cerrar menú">×</button>

        <a href="./">inicio</a>

        <button class="mobile-section-button" id="mobile-products-toggle"
          type="button" aria-expanded="false">
          productos <i class="fas fa-angle-down"></i>
        </button>

        <div class="mobile-submenu" id="mobile-products-links">
          <a href="./">ver todo</a>
        </div>

        <button class="mobile-section-button" id="mobile-info-toggle"
          type="button" aria-expanded="false">
          información <i class="fas fa-angle-down"></i>
        </button>

        <div class="mobile-submenu" id="mobile-info-links">
          <a href="nosotros.html">nosotros</a>
          <a href="compras-envios.html">compras / envíos</a>
          <a href="devoluciones.html">devoluciones</a>
        </div>

        <a href="#" class="open-contact-modal">contacto</a>
      </nav>
    `;

    const mount = document.getElementById("site-header");

    if (!mount) {
      console.warn("No se encontró el contenedor #site-header.");
      return;
    }

    mount.innerHTML = header;

    fetch("https://moron-madrid-api.moronmadrid.workers.dev/announcement-bar")
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(data => {
        const announcement = mount.querySelector("#announcement-message");
        if (announcement && typeof data.message === "string" && data.message.trim()) {
          announcement.textContent = data.message.trim();
        }
      })
      .catch(() => {});

    /* DESPLEGABLES DESKTOP: apertura/cierre por zona completa.
       Se usa delegación de puntero y un pequeño margen de salida
       para evitar que un cambio de hit-testing cierre el menú. */
    initializeDesktopHover(mount);

    // Header compacto al desplazarse: mantiene sticky y reduce el alto.
    if (window.__mmHeaderScrollHandler) {
      window.removeEventListener("scroll", window.__mmHeaderScrollHandler);
    }

    window.__mmHeaderScrollHandler = () => {
      const siteHeader = mount.querySelector(".site-header");
      if (!siteHeader) return;
      const compact = siteHeader.classList.contains("is-compact");
      if (!compact && window.scrollY > 40) siteHeader.classList.add("is-compact");
      else if (compact && window.scrollY < 18) siteHeader.classList.remove("is-compact");
    };

    window.addEventListener("scroll", window.__mmHeaderScrollHandler, { passive: true });
    window.__mmHeaderScrollHandler();

    /* El header conserva el menú de información y el menú mobile.
       Las categorías viven en la barra propia del catálogo. */
    initializeMenu();
  }

  /* =====================================================
     HOVER DESKTOP ROBUSTO
     ===================================================== */

  function initializeDesktopHover(mount) {
    const closeTimers = new WeakMap();

    mount.querySelectorAll(".site-header .nav-group").forEach(group => {
      const button = group.querySelector(".nav-button");
      const dropdown = group.querySelector(".header-dropdown");
      if (!button || !dropdown) return;

      const open = () => {
        const timer = closeTimers.get(group);
        if (timer) clearTimeout(timer);
        closeTimers.delete(group);
        dropdown.hidden = false;
        button.setAttribute("aria-expanded", "true");
      };

      const close = () => {
        const timer = setTimeout(() => {
          dropdown.hidden = true;
          button.setAttribute("aria-expanded", "false");
          closeTimers.delete(group);
        }, 220);
        closeTimers.set(group, timer);
      };

      group.addEventListener("pointerover", event => {
        if (event.pointerType === "touch") return;
        if (event.relatedTarget && group.contains(event.relatedTarget)) return;
        open();
      });

      group.addEventListener("pointerout", event => {
        if (event.pointerType === "touch") return;
        if (event.relatedTarget && group.contains(event.relatedTarget)) return;
        close();
      });

      group.addEventListener("focusin", open);
      group.addEventListener("focusout", event => {
        if (event.relatedTarget && group.contains(event.relatedTarget)) return;
        close();
      });
    });
  }

  /* =====================================================
     MENÚ DE PÁGINAS INTERNAS
     ===================================================== */

  function initializeMenu() {
    const infoToggle = document.getElementById("info-toggle");
    const infoDropdown = document.getElementById("info-dropdown");

    const mobilePanel = document.getElementById("mobile-panel");
    const mobileMenuButton = document.getElementById("mobile-menu-toggle");
    const mobileCloseButton = document.getElementById("mobile-close");

    /* DESPLEGABLE DE INFORMACIÓN */

    infoToggle?.addEventListener("click", () => {
      const opening = infoDropdown.hidden;
      infoDropdown.hidden = !opening;
      infoToggle.setAttribute("aria-expanded", String(opening));
    });

    document.addEventListener("click", event => {
      if (event.target.closest("#info-toggle, #info-dropdown")) return;
      if (infoDropdown) infoDropdown.hidden = true;
      infoToggle?.setAttribute("aria-expanded", "false");
    });

    /* MENÚ MOBILE */

    function openMobileMenu() {
      if (!mobilePanel) return;

      mobilePanel.hidden = false;

      requestAnimationFrame(() => {
        mobilePanel.classList.add("is-open");
      });

      mobileMenuButton?.setAttribute("aria-expanded", "true");
      document.body.style.overflow = "hidden";
    }

    function closeMobileMenu() {
      if (!mobilePanel) return;

      mobilePanel.classList.remove("is-open");

      mobileMenuButton?.setAttribute("aria-expanded", "false");
      document.body.style.overflow = "";

      setTimeout(() => {
        if (!mobilePanel.classList.contains("is-open")) {
          mobilePanel.hidden = true;
        }
      }, 350);
    }

    mobileMenuButton?.addEventListener("click", openMobileMenu);
    mobileCloseButton?.addEventListener("click", closeMobileMenu);

    /* SUBMENÚS MOBILE */

    function toggleMobileSection(buttonId, submenuId) {
      const button = document.getElementById(buttonId);
      const submenu = document.getElementById(submenuId);

      if (!button || !submenu) return;

      button.addEventListener("click", () => {
        const opening = !submenu.classList.contains("is-open");

        submenu.classList.toggle("is-open", opening);
        button.setAttribute("aria-expanded", String(opening));
      });
    }

    toggleMobileSection(
      "mobile-info-toggle",
      "mobile-info-links"
    );

    toggleMobileSection(
      "mobile-products-toggle",
      "mobile-products-links"
    );

    /* CATEGORÍAS DINÁMICAS DEL CATÁLOGO */
    async function loadMobileCategories() {
      const submenu = document.getElementById("mobile-products-links");
      if (!submenu) return;

      try {
        const response = await fetch("https://moron-madrid-api.moronmadrid.workers.dev/categories");
        if (!response.ok) throw new Error("No se pudieron cargar las categorías.");
        const data = await response.json();
        const categories = Array.isArray(data.categories) ? data.categories : [];

        const categoryOrder = [
          "accesorios",
          "partes de arriba",
          "partes de abajo",
          "prendas unicas"
        ];
        const normalize = value => String(value || "")
          .normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
          .toLowerCase().trim();

        categories.sort((a, b) => {
          const indexA = categoryOrder.indexOf(normalize(a.name));
          const indexB = categoryOrder.indexOf(normalize(b.name));
          return (indexA < 0 ? categoryOrder.length : indexA) -
            (indexB < 0 ? categoryOrder.length : indexB);
        });

        categories.forEach(category => {
          const link = document.createElement("a");
          link.href = "./?category=" + encodeURIComponent(category.id);
          link.textContent = String(category.name || "").toLowerCase();
          submenu.appendChild(link);
        });
      } catch (error) {
        console.error("Error al cargar categorías del menú mobile:", error);
      }
    }

    loadMobileCategories();

    /* CERRAR CON ESCAPE */

    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;

      closeMobileMenu();

      if (infoDropdown) infoDropdown.hidden = true;
      infoToggle?.setAttribute("aria-expanded", "false");
    });
  }

  /* =====================================================
     INICIO
     ===================================================== */

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", renderHeader);
  } else {
    renderHeader();
  }

})();

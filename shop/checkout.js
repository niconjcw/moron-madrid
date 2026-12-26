
/* =========================================
   MORÓN MADRID — CHECKOUT
========================================= */

(function () {
  "use strict";

  /* =========================================
     CONFIGURACIÓN
  ========================================= */

  const API_URL = "https://moron-madrid-api.moronmadrid.workers.dev";
  const CART_KEY = "mm_cart";
  const COUPON_KEY = "mm_cart_coupon";
  const CURRENCY = "es-AR";
  const TRANSFER_EMAIL = "hola@moronmadrid.com";

  let cart = [];
  let coupon = null;
  let subtotal = 0;
  let submitting = false;
  let paymentSettings = null;
  let installmentsRequestId = 0;
  let installmentsLastRequestedAmount = 0;
  let shippingQuote = null;

  /* =========================================
     UTILIDADES
  ========================================= */

  function formatPrice(value) {
    return "$ " + Number(value || 0).toLocaleString(CURRENCY);
  }

  function getElement(id) {
    return document.getElementById(id);
  }

  function setRowVisibility(element, visible) {
    if (!element) return;

    element.hidden = !visible;

    if (visible) {
      element.style.removeProperty("display");
    } else {
      element.style.setProperty("display", "none", "important");
    }
  }

  function showMessage(message, type = "") {
    const element = getElement("checkout-message");
    if (!element) return;

    element.textContent = message;
    element.style.color =
      type === "error" ? "#b3261e" :
      type === "success" ? "#287a3d" :
      "#555";
  }

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY));
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  async function readResponse(response) {
    try {
      return await response.json();
    } catch {
      return {};
    }
  }

  function getCouponDiscount() {
    return coupon
      ? Math.max(0, Number(coupon.discount_amount) || 0)
      : 0;
  }

  function getTransferDiscount() {
    if (
      !paymentSettings ||
      Number(paymentSettings.transfer_enabled) !== 1
    ) {
      return 0;
    }

    const remaining = Math.max(
      0,
      subtotal - getCouponDiscount()
    );

    return Math.floor(
      remaining * Number(paymentSettings.transfer_percent) / 100
    );
  }

  function getEstimatedTransferTotal() {
    const shippingCost = getSelectedShippingMethod() === "epick" ? Number(shippingQuote?.price) || 0 : 0;
    return Math.max(0, subtotal - getCouponDiscount() - getTransferDiscount() + shippingCost);
  }

  function getSelectedPaymentMethod() {
    return document.querySelector('input[name="payment_method"]:checked')?.value;
  }

  function getSelectedShippingMethod() {
    return document.querySelector(
      'input[name="shipping_method"]:checked'
    )?.value || null;
  }

  function isPickupSelected() {
    return getSelectedShippingMethod() === "retiro_haedo";
  }

  function methodIsAcordar(method) {
    return method === "acordar";
  }

  function updateShippingFields() {
    const pickup = isPickupSelected();
    [
      "shipping_street", "shipping_number", "shipping_city",
      "shipping_province", "postal_code", "shipping_extra"
    ].forEach(id => {
      const field = getElement(id);
      if (!field) return;
      field.required = !pickup && id !== "shipping_extra";
      const wrapper = field.closest(".checkout-field");
      if (wrapper) wrapper.hidden = pickup;
    });

  }

  function updateAcordarAvailability() {
    const input = document.querySelector('input[name="payment_method"][value="acordar"]');
    if (!input) return;
    const label = input.closest("label");
    const available = isPickupSelected();
    input.disabled = !available;
    if (label) label.hidden = !available;
    if (!available && input.checked) {
      const alternative = document.querySelector('input[name="payment_method"][value="mercadopago"]');
      if (alternative) alternative.checked = true;
    }
  }

  function shippingDetailsComplete() {
    if (isPickupSelected()) {
      return ["customer_name", "email", "phone"].every(id =>
        String(getElement(id)?.value || "").trim()
      );
    }
    return [
      "customer_name", "email", "phone", "shipping_street",
      "shipping_number", "shipping_city", "shipping_province", "postal_code"
    ].every(id => String(getElement(id)?.value || "").trim());
  }

  function renderShippingOptions() {
    const container = getElement("shipping-options");
    if (container) container.hidden = false;
  }

  /* =========================================
     NÚMERO VISIBLE DEL PEDIDO
  ========================================= */

  function getVisibleOrderNumber(order) {
    if (
      order.order_number !== undefined &&
      order.order_number !== null
    ) {
      return "#" + Number(order.order_number);
    }

    return "#" + String(order.order_id || "");
  }

  /* =========================================
     CONFIGURACIÓN PÚBLICA DE PAGOS
  ========================================= */

  async function loadPaymentSettings() {
    const response = await fetch(
      `${API_URL}/payment-settings`,
      {
        method: "GET",
        cache: "no-store"
      }
    );

    const data = await readResponse(response);

    if (!response.ok || !data.settings) {
      throw new Error("No se pudo cargar la configuración de pagos.");
    }

    paymentSettings = {
      transfer_enabled: Number(data.settings.transfer_enabled),
      transfer_percent: Number(data.settings.transfer_percent),
      transfer_alias: String(data.settings.transfer_alias || "").trim(),
      transfer_holder: String(data.settings.transfer_holder || "").trim()
    };

    const transferDescription = getElement("checkout-transfer-payment-description");
    if (transferDescription) {
      const percent = paymentSettings.transfer_percent;
      transferDescription.textContent = percent > 0
        ? `descuento del ${percent}% sobre el importe después del cupón.`
        : "descuento por transferencia sujeto a disponibilidad.";
    }
  }

  /* =========================================
     RESUMEN DEL PEDIDO
  ========================================= */

  function renderProducts() {
    const container = getElement("checkout-products");

    if (!container) return;

    container.replaceChildren();

    cart.forEach(item => {
      const product = document.createElement("div");
      product.className = "checkout-product";

      const image = document.createElement("img");
      image.src = item.image || "";
      image.alt = item.name || "Producto";
      image.loading = "lazy";

      const info = document.createElement("div");
      info.className = "checkout-product-name";

      const name = document.createElement("strong");
      name.textContent = item.name || "Producto";

      const details = document.createElement("span");
      details.textContent =
        `${item.quantity} × ${formatPrice(item.price)}` +
        (item.variant_name ? ` · talle ${item.variant_name}` : "");

      const price = document.createElement("strong");
      price.textContent = formatPrice(
        Number(item.price) * Number(item.quantity)
      );

      info.append(name, details);
      product.append(image, info, price);
      container.appendChild(product);
    });

    subtotal = cart.reduce(
      (total, item) =>
        total + Number(item.price) * Number(item.quantity),
      0
    );

    getElement("checkout-subtotal").textContent =
      formatPrice(subtotal);

    renderSummary();
  }

  async function requestCheckoutInstallments() {
    const amount = Math.round(
      Math.max(0, subtotal - getCouponDiscount())
    );
    const body = getElement("checkout-mp-installments");
    if (!body || amount < 100 || amount === installmentsLastRequestedAmount) return;

    installmentsLastRequestedAmount = amount;
    const requestId = ++installmentsRequestId;
    body.innerHTML = '<tr><td colspan="3">consultando financiación…</td></tr>';

    try {
      const response = await fetch(
        `${API_URL}/payment-installments?amount=${encodeURIComponent(amount)}`,
        { method: "GET", cache: "no-store" }
      );
      const data = await readResponse(response);
      if (!response.ok) throw new Error(data.error || "No se pudieron consultar las cuotas.");
      if (requestId !== installmentsRequestId) return;

      const apiRows = Array.isArray(data.installments) ? data.installments : [];
      const rows = [
        { installments: 2, installment_amount: amount / 2, total_amount: amount, no_interest: true },
        { installments: 3, installment_amount: amount / 3, total_amount: amount, no_interest: true },
        ...apiRows.filter(item => Number(item.installments) === 6)
      ];
      body.replaceChildren();

      rows.forEach(item => {
        const labels = (item.labels || []).flatMap(label => String(label).split("|"));
        const cft = labels.find(label => /CFT_/i.test(label)) || "CFT: —";
        const tea = labels.find(label => /TEA_/i.test(label)) || "TEA: —";
        const interest = item.no_interest
          ? "sin interés"
          : [cft.replace(/_/g, " "), tea.replace(/_/g, " ")].join(" ");

        const row = document.createElement("tr");
        const installmentsCell = document.createElement("td");
        installmentsCell.textContent = `${item.installments}x ${formatPrice(item.installment_amount)}`;
        const interestCell = document.createElement("td");
        interestCell.textContent = interest;
        const totalCell = document.createElement("td");
        totalCell.textContent = formatPrice(item.total_amount);
        row.append(installmentsCell, interestCell, totalCell);
        body.appendChild(row);
      });

      if (!rows.some(item => Number(item.installments) === 6)) {
        const row = document.createElement("tr");
        row.innerHTML = '<td colspan="3">hasta 6 cuotas con interés, según tarjeta y banco.</td>';
        body.appendChild(row);
      }
    } catch (error) {
      if (requestId !== installmentsRequestId) return;
      body.innerHTML = '<tr><td colspan="3">2 y 3 cuotas sin interés; hasta 6 con interés.</td></tr>';
    }
  }

  function renderCoupon() {
    renderSummary();
  }

  function renderLiveDetails() {
    const container = getElement("checkout-live-details");
    if (!container) return;

    container.replaceChildren();
    const rows = [];
    const add = (label, value) => {
      const clean = String(value || "").trim();
      if (clean) rows.push([label, clean]);
    };

    add("email", getElement("email")?.value);
    add("nombre y apellido", getElement("customer_name")?.value);
    add("teléfono", getElement("phone")?.value);
    add("dni", getElement("customer_dni")?.value);

    const shippingMethod = getSelectedShippingMethod();
    if (shippingMethod === "epick") add("entrega", "e-pick a domicilio");
    if (shippingMethod === "retiro_haedo") add("entrega", "retiro en Haedo");

    if (shippingMethod === "epick") {
      const address = [
        [getElement("shipping_street")?.value, getElement("shipping_number")?.value].filter(Boolean).join(" "),
        getElement("shipping_city")?.value,
        getElement("shipping_province")?.value,
        getElement("postal_code")?.value && "cp " + getElement("postal_code").value,
        getElement("shipping_extra")?.value
      ].filter(Boolean).join(", ");
      add("dirección", address);
    }

    const payment = getSelectedPaymentMethod();
    const paymentLabels = {
      mercadopago: "mercado pago",
      uala: "ualá bis",
      transferencia: "transferencia bancaria",
      acordar: "acordar pago en Haedo"
    };
    add("pago", paymentLabels[payment]);

    if (!rows.length) return;

    const heading = document.createElement("div");
    heading.className = "checkout-live-heading";
    heading.textContent = "tus datos";
    container.appendChild(heading);

    rows.forEach(([label, value]) => {
      const row = document.createElement("div");
      row.className = "checkout-live-row";
      const labelElement = document.createElement("span");
      labelElement.className = "checkout-live-label";
      labelElement.textContent = label;
      const valueElement = document.createElement("strong");
      valueElement.className = "checkout-live-value";
      valueElement.textContent = value;
      row.append(labelElement, valueElement);
      container.appendChild(row);
    });
  }

  function renderSummary() {
    const couponRow = getElement("checkout-coupon-row");
    const couponAmount = getElement("checkout-coupon-discount");

    const transferRow = getElement("checkout-transfer-row");
    const transferAmount = getElement("checkout-transfer-discount");

    const totalElement = getElement("checkout-total");
    const shippingRow = getElement("checkout-shipping-row");
    const shippingAmount = getElement("checkout-shipping-cost");

    const method = getSelectedPaymentMethod();
    const selectedShippingMethod = getSelectedShippingMethod();
    const isTransfer = method === "transferencia";

    const couponDiscount = getCouponDiscount();

    const transferDiscount = isTransfer
      ? getTransferDiscount()
      : 0;

    /* DESCUENTO POR CUPÓN */

    if (couponRow && couponAmount) {
      setRowVisibility(couponRow, couponDiscount > 0);

      couponAmount.textContent =
        "− " + formatPrice(couponDiscount);
    }

    /* DESCUENTO POR TRANSFERENCIA */

    if (transferRow && transferAmount) {
      const showTransferDiscount =
        isTransfer &&
        paymentSettings &&
        Number(paymentSettings.transfer_enabled) === 1 &&
        transferDiscount > 0;

      setRowVisibility(transferRow, showTransferDiscount);

      transferAmount.textContent =
        "− " + formatPrice(transferDiscount);
    }

    const shippingCost = getSelectedShippingMethod() === "epick" ? Number(shippingQuote?.price) || 0 : 0;
    if (shippingRow && shippingAmount) {
      setRowVisibility(shippingRow, shippingCost > 0);
      shippingAmount.textContent = formatPrice(shippingCost);
    }

    /* TOTAL */
    if (totalElement) {
      totalElement.textContent = formatPrice(Math.max(0, subtotal - couponDiscount - transferDiscount + shippingCost));
    }

    requestCheckoutInstallments();
    renderLiveDetails();

    /* NOTA DE TRANSFERENCIA */

    const transferNote = getElement("checkout-transfer-note");

    if (transferNote) {
      setRowVisibility(transferNote, isTransfer);

      if (isTransfer && paymentSettings) {
        transferNote.textContent =
          "el total incluye el descuento por transferencia.";
      }
    }
  }

  /* =========================================
     VALIDAR CUPÓN
  ========================================= */

  async function validateCoupon() {
    const code = localStorage.getItem(COUPON_KEY);

    if (!code) {
      coupon = null;
      renderSummary();
      return;
    }

    try {
      const response = await fetch(`${API_URL}/discounts/validate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          code,
          items: cart.map(item => ({
            product_id: item.product_id,
            quantity: Number(item.quantity)
          }))
        })
      });

      const data = await readResponse(response);

      if (!response.ok || !data.valido) {
        localStorage.removeItem(COUPON_KEY);
        coupon = null;

        showMessage(
          "El cupón ya no está disponible y no se aplicará a esta compra.",
          "error"
        );

        renderSummary();
        return;
      }

      coupon = {
        code: data.code || code,
        discount_amount: Number(data.discount_amount) || 0
      };

      renderCoupon();

    } catch (error) {
      coupon = null;

      showMessage(
        "No se pudo verificar el cupón. Podés continuar sin él.",
        "error"
      );

      renderSummary();
    }
  }

  /* =========================================
     ACTUALIZAR MÉTODO DE PAGO
  ========================================= */

  function updatePaymentDisplay() {
    renderSummary();
  }

  /* =========================================
     HABILITAR / DESHABILITAR TRANSFERENCIA
  ========================================= */

  function configureTransferPayment() {
    const transferInput = document.querySelector(
      'input[name="payment_method"][value="transferencia"]'
    );

    if (!transferInput) return;

    const transferLabel = transferInput.closest("label");

    const available =
      paymentSettings &&
      Number(paymentSettings.transfer_enabled) === 1;

    transferInput.disabled = !available;

    if (transferLabel) {
      transferLabel.hidden = !available;
    }

    if (!available && transferInput.checked) {
      const alternative = document.querySelector(
        'input[name="payment_method"]:not([value="transferencia"]):not(:disabled)'
      );

      if (alternative) {
        alternative.checked = true;
      }
    }
  }

  /* =========================================
     HABILITAR UALÁ BIS
  ========================================= */

  function disableUnavailablePayments() {
    const ualaInput = document.querySelector(
      'input[name="payment_method"][value="uala"]'
    );

    if (!ualaInput) return;

    ualaInput.disabled = false;

    const ualaLabel = ualaInput.closest("label");

    if (ualaLabel) {
      ualaLabel.style.opacity = "1";
      ualaLabel.style.cursor = "pointer";
      ualaLabel.title = "";
    }
  }

  /* =========================================
     DATOS DEL PEDIDO
  ========================================= */

  function getCheckoutData() {
    const form = getElement("checkout-form");
    const formData = new FormData(form);
    const shippingMethod = formData.get("shipping_method");
    const paymentMethod = formData.get("payment_method");
    const street = String(formData.get("shipping_street") || "").trim();
    const number = String(formData.get("shipping_number") || "").trim();
    const city = String(formData.get("shipping_city") || "").trim();
    const province = String(formData.get("shipping_province") || "").trim();
    const extra = String(formData.get("shipping_extra") || "").trim();

    return {
      customer_name: String(formData.get("customer_name") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      phone: String(formData.get("phone") || "").trim(),
      customer_dni: String(formData.get("customer_dni") || "").trim(),
      shipping_address: [street + " " + number, city, province].filter(Boolean).join(", "),
      shipping_street: street,
      shipping_number: number,
      shipping_city: city,
      shipping_province: province,
      shipping_extra: extra,
      postal_code: String(formData.get("postal_code") || "").trim(),
      shipping_method: shippingMethod,
      shipping_note: extra,
      payment_method: paymentMethod,
      items: cart.map(item => ({
        product_id: item.product_id,
        variant_id: item.variant_id || null,
        quantity: Number(item.quantity)
      })),
      discount_code: coupon?.code || null,
      shipping_quote_price: getSelectedShippingMethod() === "epick" ? Number(shippingQuote?.price) || 0 : 0
    };
  }

  /* =========================================
     CREAR PEDIDO
  ========================================= */

  async function createOrder(orderData) {
    const response = await fetch(`${API_URL}/checkout/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(orderData)
    });

    const data = await readResponse(response);

    if (!response.ok || !data.order_id) {
      throw new Error(
        data.message ||
        data.error ||
        "No se pudo crear el pedido. Revisá los datos e intentá nuevamente."
      );
    }

    return data;
  }

  /* =========================================
     MOSTRAR TOTAL CONFIRMADO POR EL SERVIDOR
  ========================================= */

  function renderServerTotal(order) {
    if (order.total === undefined || order.total === null) {
      return;
    }

    const totalElement = getElement("checkout-total");

    if (totalElement) {
      totalElement.textContent = formatPrice(order.total);
    }

    if (order.shipping_cost !== undefined) {
      const shippingRow = getElement("checkout-shipping-row");
      const shippingAmount = getElement("checkout-shipping-cost");
      if (shippingRow && shippingAmount) {
        const shippingCost = Number(order.shipping_cost) || 0;
        setRowVisibility(shippingRow, shippingCost > 0);
        shippingAmount.textContent = formatPrice(shippingCost);
      }
    }

    if (order.transfer_discount !== undefined) {
      const transferRow = getElement("checkout-transfer-row");
      const transferAmount = getElement("checkout-transfer-discount");

      if (transferRow && transferAmount) {
        const isTransfer = order.payment_method === "transferencia";
        const discount = Number(order.transfer_discount) || 0;

        setRowVisibility(
          transferRow,
          isTransfer && discount > 0
        );

        transferAmount.textContent =
          "− " + formatPrice(discount);
      }
    }
  }

  /* =========================================
     MODAL DE TRANSFERENCIA
  ========================================= */

  function openTransferModal() {
    const modal = getElement("checkout-transfer-modal");

    const alias = paymentSettings?.transfer_alias || "";
    const holder = paymentSettings?.transfer_holder || "";

    getElement("transfer-modal-alias").textContent =
      alias || "No configurado";

    getElement("transfer-modal-holder").textContent =
      holder || "No configurado";

    getElement("transfer-modal-total").textContent =
      formatPrice(getEstimatedTransferTotal());

    getElement("transfer-modal-error").textContent = "";

    const warning = getElement("transfer-modal-warning");
    const confirmButton = getElement("confirm-transfer-order");

    const bankDataComplete = Boolean(alias && holder);

    warning.hidden = bankDataComplete;

    if (!bankDataComplete) {
      warning.textContent =
        "Los datos bancarios todavía no están completos. Contactanos antes de realizar la transferencia.";
    }

    confirmButton.disabled = !bankDataComplete;

    getElement("transfer-modal-details").hidden = false;
    getElement("transfer-modal-success").hidden = true;

    modal.hidden = false;
    document.body.style.overflow = "hidden";

    getElement("transfer-modal-close").focus();
  }

  function closeTransferModal() {
    const modal = getElement("checkout-transfer-modal");

    if (submitting) return;

    modal.hidden = true;
    document.body.style.overflow = "";
  }

  async function copyTransferAlias() {
    const alias = paymentSettings?.transfer_alias || "";

    if (!alias) return;

    const button = getElement("transfer-copy-alias");

    try {
      await navigator.clipboard.writeText(alias);
      button.textContent = "¡alias copiado!";

      setTimeout(() => {
        button.textContent = "copiar alias";
      }, 2000);

    } catch (error) {
      const temporaryInput = document.createElement("textarea");
      temporaryInput.value = alias;
      temporaryInput.style.position = "fixed";
      temporaryInput.style.opacity = "0";

      document.body.appendChild(temporaryInput);
      temporaryInput.select();

      try {
        document.execCommand("copy");
        button.textContent = "¡alias copiado!";
      } catch {
        button.textContent = "no se pudo copiar";
      }

      temporaryInput.remove();

      setTimeout(() => {
        button.textContent = "copiar alias";
      }, 2000);
    }
  }

  /* =========================================
     EMAIL CON DATOS DEL PEDIDO — GMAIL
  ========================================= */

  function buildTransferEmail(order) {
    const visibleNumber = getVisibleOrderNumber(order);
    const total = formatPrice(order.total);

    const subject =
      `Comprobante de transferencia — Pedido ${visibleNumber}`;

    const body = [
      "Hola Morón Madrid,",
      "",
      "Adjunto el comprobante de transferencia de mi compra.",
      "",
      `Número de pedido: ${visibleNumber}`,
      `Importe transferido: ${total}`,
      "",
      "Nombre: " +
        String(getElement("customer_name").value || "").trim(),
      "",
      "Muchas gracias."
    ].join("\n");

    return (
      "https://mail.google.com/mail/?view=cm&fs=1" +
      `&to=${encodeURIComponent(TRANSFER_EMAIL)}` +
      `&su=${encodeURIComponent(subject)}` +
      `&body=${encodeURIComponent(body)}`
    );
  }

  /* =========================================
     MOSTRAR PEDIDO REGISTRADO
  ========================================= */

  function showTransferSuccess(order) {
    const visibleNumber = getVisibleOrderNumber(order);

    getElement("transfer-modal-details").hidden = true;
    getElement("transfer-modal-success").hidden = false;

    getElement("transfer-success-order-id").textContent =
      "pedido " + visibleNumber;

    getElement("transfer-success-total").textContent =
      formatPrice(order.total);

    getElement("transfer-email-link").href =
      buildTransferEmail(order);

    getElement("transfer-modal-close").hidden = true;

    const button = getElement("checkout-submit");

    button.disabled = true;
    button.textContent = "pedido registrado";

    showMessage(
      `Tu pedido ${visibleNumber} fue registrado correctamente.`,
      "success"
    );
  }

  /* =========================================
     CONFIRMAR PEDIDO POR TRANSFERENCIA
  ========================================= */

  async function confirmTransferOrder() {
    if (submitting) return;

    const button = getElement("confirm-transfer-order");
    const originalText = button.textContent;

    submitting = true;
    button.disabled = true;
    button.textContent = "registrando pedido...";

    getElement("transfer-modal-error").textContent = "";

    try {
      const orderData = getCheckoutData();

      const order = await createOrder(orderData);

      renderServerTotal(order);
      showTransferSuccess(order);

    } catch (error) {
      getElement("transfer-modal-error").textContent =
        error.message;

      button.disabled = false;
      button.textContent = originalText;

      submitting = false;
      return;
    }

    submitting = false;
  }

  /* =========================================
     GENERAR PAGO — MERCADO PAGO / UALÁ BIS
  ========================================= */

  async function createPayment(orderId, method) {
    const endpoints = {
      mercadopago: "/payments/mercadopago/create",
      uala: "/payments/uala/create"
    };

    const endpoint = endpoints[method];

    const response = await fetch(
      `${API_URL}${endpoint}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          order_id: orderId
        })
      }
    );

    const data = await readResponse(response);

    if (!response.ok) {
      throw new Error(
        data.message ||
        data.error ||
        "No se pudo iniciar el pago. El pedido quedó registrado."
      );
    }

    const checkoutUrl = data.checkout_url;

    if (!checkoutUrl) {
      throw new Error(
        "El pedido se creó, pero no recibimos el enlace de pago."
      );
    }

    return checkoutUrl;
  }

  /* =========================================
     CONFIRMAR COMPRA
  ========================================= */

  async function handleSubmit(event) {
    event.preventDefault();

    if (submitting) return;

    const form = getElement("checkout-form");

    if (!form.reportValidity()) return;

    if (!cart.length) {
      showMessage("Tu carrito está vacío.", "error");
      return;
    }

    const selectedShippingMethod = getSelectedShippingMethod();
    if (!selectedShippingMethod) {
      showMessage("Completá tus datos y elegí una opción de envío.", "error");
      return;
    }
    if (methodIsAcordar(getSelectedPaymentMethod()) && selectedShippingMethod !== "retiro_haedo") {
      showMessage("Acordar pago está disponible únicamente para retiro en Haedo.", "error");
      return;
    }
    const method = getSelectedPaymentMethod();

    if (method === "acordar" && selectedShippingMethod !== "retiro_haedo") {
      showMessage("Acordar pago está disponible únicamente para retiro en Haedo.", "error");
      return;
    }

    if (
      method === "transferencia" &&
      (
        !paymentSettings ||
        Number(paymentSettings.transfer_enabled) !== 1
      )
    ) {
      showMessage(
        "La transferencia bancaria no está disponible en este momento. Elegí otro método de pago.",
        "error"
      );
      return;
    }

    /* LA TRANSFERENCIA ABRE EL MODAL ANTES DE CREAR EL PEDIDO */

    if (method === "transferencia") {
      showMessage("");
      openTransferModal();
      return;
    }

    /* OTROS MÉTODOS DE PAGO */

    const button = getElement("checkout-submit");
    const originalText = button.textContent;

    submitting = true;
    button.disabled = true;
    button.textContent = "procesando...";
    showMessage("");

    try {
      const orderData = getCheckoutData();
      const order = await createOrder(orderData);

      renderServerTotal(order);

      if (
        method === "mercadopago" ||
        method === "uala"
      ) {
        button.textContent =
          method === "uala"
            ? "conectando con ualá bis..."
            : "conectando con mercado pago...";

        const checkoutUrl = await createPayment(
          order.order_id,
          method
        );

        window.location.assign(checkoutUrl);
        return;
      }

      const visibleNumber = getVisibleOrderNumber(order);

      showMessage(
        `Tu pedido ${visibleNumber} fue registrado. ` +
        `Total: ${formatPrice(order.total)}. ` +
        "Nos comunicaremos para coordinar el pago.",
        "success"
      );

      button.textContent = "pedido registrado";

    } catch (error) {
      showMessage(error.message, "error");

      button.disabled = false;
      button.textContent = originalText;
      submitting = false;
    }
  }

  /* =========================================
     INICIALIZACIÓN
  ========================================= */

  async function init() {
    cart = loadCart();

    if (!cart.length) {
      window.location.replace("/shop/");
      return;
    }

    renderProducts();

    try {
      await loadPaymentSettings();
    } catch (error) {
      paymentSettings = null;

      showMessage(
        "No se pudo cargar la configuración de transferencia. Podés elegir otro método de pago.",
        "error"
      );
    }

    configureTransferPayment();
    await validateCoupon();

    disableUnavailablePayments();
    updateShippingFields();
    updateAcordarAvailability();

    const emailInput = getElement("email");
    const continueEmail = getElement("continue-email");
    const quotePostal = getElement("shipping-quote-postal");
    const calculateShipping = getElement("calculate-shipping");
    const quoteMessage = getElement("shipping-quote-message");
    const shippingOptions = getElement("shipping-options");

    emailInput.addEventListener("input", renderSummary);

    continueEmail.addEventListener("click", () => {
      if (!emailInput.reportValidity()) return;
      renderSummary();
      getElement("shipping-search-step").hidden = false;
      getElement("shipping-search-step").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    quotePostal.addEventListener("input", () => {
      quotePostal.value = quotePostal.value.replace(/\D/g, "").slice(0, 4);
      calculateShipping.disabled = false;
      shippingQuote = null;
      shippingOptions.replaceChildren();
      getElement("continue-shipping").disabled = true;
      renderSummary();
    });
    calculateShipping.addEventListener("click", async () => {
      const postalCode = quotePostal.value.trim();
      if (!/^\d{4}$/.test(postalCode)) return;
      calculateShipping.disabled = true;
      calculateShipping.textContent = "calculando...";
      quoteMessage.textContent = "consultando opciones de envío...";
      quoteMessage.style.color = "#555";
      shippingOptions.replaceChildren();
      shippingQuote = null;
      const pickup = document.createElement("label");
      pickup.className = "checkout-option";
      pickup.innerHTML = '<input type="radio" name="shipping_method" value="retiro_haedo"><span><strong>retiro en Haedo · sin costo</strong><small>retirá tu compra en Haedo, Buenos Aires. coordinaremos día y horario.</small></span>';
      shippingOptions.appendChild(pickup);
      try {
        const response = await fetch(`${API_URL}/shipping/epick/quote`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ postal_code: postalCode, value: Math.max(1, subtotal) })
        });
        const data = await readResponse(response);
        if (!response.ok) throw new Error(data.error || "no se pudo calcular el envío.");
        if (data.available && data.isValid === true) {
          shippingQuote = { price: Number(data.price) || 0, eta: Array.isArray(data.eta) ? data.eta : [], postal_code: postalCode };
          const eta = shippingQuote.eta.filter(Boolean).join("–");
          const label = document.createElement("label");
          label.className = "checkout-option";
          label.innerHTML = `<input type="radio" name="shipping_method" value="epick"><span><strong>e-pick · ${formatPrice(shippingQuote.price)}</strong><small>${eta ? "entrega estimada: " + eta : "envío a domicilio"}</small></span>`;
          shippingOptions.appendChild(label);
        }
        quoteMessage.textContent = data.available && data.isValid === true
          ? "seleccioná una opción para continuar."
          : "no hay envíos a domicilio habilitados para este código postal. podés retirar en Haedo.";
      } catch (error) {
        quoteMessage.textContent = error.message || "no se pudo calcular el envío.";
        quoteMessage.style.color = "#b3261e";
      } finally {
        calculateShipping.disabled = false;
        calculateShipping.textContent = "calcular envío";
      }
    });

    shippingOptions.addEventListener("change", event => {
      if (event.target.matches('input[name="shipping_method"]')) {
        updateShippingFields();
        updateAcordarAvailability();
        getElement("continue-shipping").disabled = false;
        getElement("postal_code").value = quotePostal.value.trim();
        renderSummary();
      }
    });
    ["customer_name", "phone", "shipping_street", "shipping_number", "shipping_city", "shipping_province", "shipping_extra"].forEach(id => {
      getElement(id)?.addEventListener("input", renderSummary);
    });
    const requiredCustomerFields = () => isPickupSelected()
      ? ["customer_name", "phone"]
      : ["customer_name", "phone", "shipping_street", "shipping_number", "shipping_city", "shipping_province", "postal_code"];
    const refreshPaymentStep = () => {
      const complete = requiredCustomerFields().every(id => String(getElement(id)?.value || "").trim());
      getElement("checkout-payment-step").hidden = !complete;
      const paymentSelected = !!getSelectedPaymentMethod();
      getElement("checkout-submit").hidden = !(complete && paymentSelected);
      getElement("checkout-submit").disabled = !(complete && paymentSelected);
      if (!paymentSelected) getElement("checkout-confirm-payment").hidden = true;
    };
    getElement("continue-shipping").addEventListener("click", () => {
      const selected = getSelectedShippingMethod();
      if (!selected || (selected === "epick" && !shippingQuote)) return;
      getElement("checkout-personal-step").hidden = false;
      getElement("checkout-address-step").hidden = selected === "retiro_haedo";
      refreshPaymentStep();
      getElement("checkout-personal-step").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    ["customer_name", "phone", "shipping_street", "shipping_number", "shipping_city", "shipping_province"].forEach(id => {
      getElement(id)?.addEventListener("input", refreshPaymentStep);
    });
    document.querySelectorAll('input[name="payment_method"]').forEach(input => {
      input.addEventListener("change", () => {
        getElement("checkout-confirm-payment").hidden = !document.querySelector('input[name="payment_method"]:checked');
        refreshPaymentStep();
        updatePaymentDisplay();
      });
    });
    getElement("checkout-confirm-payment").addEventListener("click", () => {
      if (!getSelectedPaymentMethod()) return;
      getElement("checkout-form").requestSubmit();
    });

    getElement("checkout-form")
      .addEventListener("submit", handleSubmit);

    getElement("confirm-transfer-order")
      .addEventListener("click", confirmTransferOrder);

    getElement("transfer-modal-close")
      .addEventListener("click", closeTransferModal);

    getElement("cancel-transfer-order")
      .addEventListener("click", closeTransferModal);

    getElement("transfer-copy-alias")
      .addEventListener("click", copyTransferAlias);

    getElement("close-transfer-success")
      .addEventListener("click", () => {
        getElement("checkout-transfer-modal").hidden = true;
        document.body.style.overflow = "";
      });

    getElement("checkout-transfer-modal")
      .addEventListener("click", event => {
        if (
          event.target.id === "checkout-transfer-modal" &&
          !submitting &&
          getElement("transfer-modal-success").hidden
        ) {
          closeTransferModal();
        }
      });

    document.addEventListener("keydown", event => {
      if (
        event.key === "Escape" &&
        !getElement("checkout-transfer-modal").hidden
      ) {
        closeTransferModal();
      }
    });

    renderShippingOptions();
    getElement("shipping-search-step").hidden = true;
    getElement("checkout-personal-step").hidden = true;
    getElement("checkout-address-step").hidden = true;
    getElement("checkout-payment-step").hidden = true;
    getElement("checkout-confirm-payment").hidden = true;
    getElement("checkout-submit").hidden = true;
    getElement("checkout-submit").disabled = true;
    getElement("continue-shipping").disabled = true;
    updateShippingFields();
    updatePaymentDisplay();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

})();

# Integracao do Widget Kommo com o Coach Pro (API propria)

Este guia descreve exatamente o que alterar no codigo do widget (`widget_kommo_coachpro-main`) para funcionar com o fluxo novo ja publicado no backend Coach Pro.

---

## 1) Endpoint oficial (novo fluxo)

Use esta URL no campo `webhook_url` das configuracoes do widget no Kommo:

`https://app.coachpro.ia.br/api/kommo/widget/analyze`

### Contrato da rota

- Metodo: `POST`
- Header obrigatorio: `Content-Type: application/json`
- Header opcional de seguranca: `x-coachpro-key` (se `KOMMO_WIDGET_API_KEY` estiver configurado no backend)
- Body:

```json
{
  "lead_id": 31435077,
  "historico_bruto": "texto da conversa capturado no card"
}
```

- Resposta esperada (200):

```json
{
  "output": {
    "perfil_disc": "D",
    "bant": {
      "budget": "...",
      "authority": "...",
      "need": "...",
      "timeline": "..."
    },
    "dor_real": "...",
    "erros_conversao": "...",
    "proxima_acao": "..."
  },
  "lead_id": 31435077,
  "note_posted": true,
  "fallback_used": false,
  "fallback_reason": null
}
```

---

## 2) Ajustes necessarios no `manifest.json`

Arquivo: `widget_kommo_coachpro-main/manifest.json`

Hoje existe apenas `webhook_url`. Recomenda-se adicionar tambem um campo de token opcional para ambiente protegido.

### Como deve ficar a secao `settings`

```json
"settings": {
  "webhook_url": {
    "name": "settings.webhook_url",
    "type": "text",
    "required": true
  },
  "api_key": {
    "name": "settings.api_key",
    "type": "text",
    "required": false
  }
}
```

Se nao quiser token agora, pode manter so `webhook_url`.

---

## 3) Ajustes necessarios no `script.js`

Arquivo: `widget_kommo_coachpro-main/script.js`

### 3.1. Corrigir texto de erro (remover referencia ao n8n)

Trocar:

`Erro no Webhook. O n8n esta rodando?`

Por:

`Erro ao chamar o Coach Pro API. Verifique URL, CORS e autenticacao.`

### 3.2. Adicionar headers customizados (se usar token)

No `$.ajax`, incluir:

```javascript
var settings = self.get_settings();
var apiKey = settings.api_key;

var headers = {};
if (apiKey && String(apiKey).trim()) {
  headers['x-coachpro-key'] = String(apiKey).trim();
}
```

E enviar no request:

```javascript
$.ajax({
  url: webhookUrl,
  method: 'POST',
  contentType: 'application/json',
  headers: headers,
  data: JSON.stringify({
    lead_id: leadId,
    historico_bruto: historico_texto
  }),
  ...
});
```

### 3.3. Tratar fallback de resposta da API

O backend pode responder com `fallback_used: true`. Mostre isso de forma visivel:

```javascript
if (data.fallback_used) {
  $resultDiv.prepend(
    '<div style="margin-bottom:8px;padding:8px;border:1px solid #f6ad55;background:#fffaf0;border-radius:4px;font-size:11px;color:#9c4221;">' +
    'Analise retornada em modo fallback (alta demanda temporaria da IA).' +
    '</div>'
  );
}
```

### 3.4. Melhorar captura de historico do card

O widget atual usa `innerText` do feed visivel. Isso e valido, mas:

- garantir que o usuario role o feed ate o contexto desejado;
- opcionalmente fazer limpeza basica antes de enviar:

```javascript
historico_texto = historico_texto.replace(/\u0000/g, '').trim();
```

### 3.5. Aumentar timeout da chamada AJAX

Como analise pode levar alguns segundos, adicionar timeout explicito:

```javascript
timeout: 45000
```

No erro de timeout:

```javascript
error: function(xhr, status) {
  if (status === 'timeout') {
    $resultDiv.html('<b style="color:orange;">A analise demorou alem do limite do widget. Tente novamente.</b>');
    return;
  }
  ...
}
```

---

## 4) Exemplo de bloco `$.ajax` recomendado (resumo)

```javascript
$.ajax({
  url: webhookUrl,
  method: 'POST',
  contentType: 'application/json',
  headers: headers,
  timeout: 45000,
  data: JSON.stringify({
    lead_id: leadId,
    historico_bruto: historico_texto
  }),
  success: function(res) {
    var data = typeof res === 'string' ? JSON.parse(res) : res;
    var output = data.output || data;
    // render com output.perfil_disc, output.bant, output.dor_real, etc.
  },
  error: function(xhr, status) {
    if (status === 'timeout') {
      $resultDiv.html('<b style="color:orange;">Timeout da analise. Tente novamente.</b>');
      return;
    }
    var msg = 'Erro ao chamar o Coach Pro API.';
    if (xhr && xhr.responseJSON && xhr.responseJSON.error) {
      msg += '<br><small>' + escapeHtml(xhr.responseJSON.error) + '</small>';
    }
    $resultDiv.html('<b style="color:red;">' + msg + '</b>');
  },
  complete: function() {
    $btn.text('REANALISAR').prop('disabled', false).css('opacity', '1');
  }
});
```

---

## 5) Checklist de publicacao do widget no Kommo

1. Atualizar `manifest.json` (URL + opcional `api_key`).
2. Atualizar `script.js` (headers, timeout, mensagens de erro).
3. Empacotar zip do widget novamente.
4. Subir no Kommo em **Integracao com codigo personalizado**.
5. Em **Configuracoes do widget**, preencher:
   - `webhook_url = https://app.coachpro.ia.br/api/kommo/widget/analyze`
   - `api_key` (se ativado no backend).
6. Testar em um lead real clicando em **ANALISAR AGORA**.
7. Validar:
   - render lateral no card;
   - nota criada na timeline do lead (`note_posted = true` no backend).

---

## 6) Observacoes importantes

- O fluxo atual da rota e **sincrono** (widget espera a resposta na mesma requisicao).
- Se o historico estiver muito grande ou a IA estiver lenta, pode haver timeout no browser.
- Se isso ocorrer com frequencia, evoluir para modelo assincrono (`job_id` + polling) em fase 2.
- Mesmo em fallback, o backend tenta manter saida util para nao quebrar a UX do consultor.


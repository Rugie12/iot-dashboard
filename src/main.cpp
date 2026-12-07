// Jednoduchý firmware pre ESP8266: poskytuje webové rozhranie z LittleFS.
// Zadanie nevyžaduje fyzickú dosku - súbor slúži ako návrh budúceho nasadenia.
#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <LittleFS.h>
#include "secrets.h"   // skopírujte zo secrets.h.example

ESP8266WebServer server(80);

void setup() {
  Serial.begin(115200);
  LittleFS.begin();

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("IP adresa: ");
  Serial.println(WiFi.localIP());

  // Hlavná stránka a ostatné súbory (style.css, logic.js, app.js)
  server.on("/", HTTP_GET, []() {
    File f = LittleFS.open("/index.html", "r");
    server.streamFile(f, "text/html");
    f.close();
  });
  server.serveStatic("/", LittleFS, "/");

  // TODO: endpointy /api/state (GET) a /api/command (POST) vracajúce JSON
  server.begin();
}

void loop() {
  server.handleClient();
}

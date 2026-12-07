# Makefile - automatizácia vývoja projektu IoT Web Dashboard
# Vyžaduje: GNU Make a Node.js (verzia 18 alebo novšia)

.PHONY: help run check test build clean

help:
	@echo Dostupne prikazy:
	@echo   make help   - zobrazi tuto napovedu
	@echo   make run    - spusti lokalny webovy server na adrese http://localhost:8080
	@echo   make check  - kontrola syntaxe zdrojoveho kodu
	@echo   make test   - spusti automatizovane testy
	@echo   make build  - pripravi subory na nasadenie do dist/
	@echo   make clean  - odstrani vygenerovane subory z dist/

run:
	node scripts/serve.js data 8080

check:
	node scripts/check.js

test:
	node --test tests/logic.test.js

build:
	node scripts/build.js

clean:
	node scripts/clean.js

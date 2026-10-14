# Spec Delta

## Purpose

Defines shop locales, default language bootstrap, and RTL/LTR layout rules so Farsi and English shoppers get correct direction and strings.

## ADDED Requirements

### Requirement: Supported locales are Farsi and English

The shop MUST support locales `fa` (Farsi) and `en` (English). UI chrome strings MUST exist for both locales. Perfume Persian and English names continue to follow the products spec.

#### Scenario: Shopper switches to English

- **WHEN** a shopper selects English
- **THEN** UI chrome strings are shown in English and the document direction is LTR

#### Scenario: Shopper switches to Farsi

- **WHEN** a shopper selects Farsi
- **THEN** UI chrome strings are shown in Farsi and the document direction is RTL

### Requirement: Default locale is Farsi

On a first visit with no saved locale preference, the shop MUST use `fa`. The shop MUST NOT choose the initial locale from the browser `Accept-Language` header.

#### Scenario: First visit with no saved preference

- **WHEN** a visitor opens the shop for the first time and has no saved locale preference
- **THEN** the active locale is `fa`

#### Scenario: Browser prefers English on first visit

- **WHEN** a visitor opens the shop for the first time, has no saved locale preference, and the browser prefers English
- **THEN** the active locale is still `fa`

### Requirement: Farsi is RTL and English is LTR

When the active locale is `fa`, the document MUST use right-to-left layout for chrome, navigation, and spacing. When the active locale is `en`, the document MUST use left-to-right layout.

#### Scenario: Farsi layout direction

- **WHEN** the active locale is `fa`
- **THEN** the root document direction is RTL

#### Scenario: English layout direction

- **WHEN** the active locale is `en`
- **THEN** the root document direction is LTR

### Requirement: Admin panel shares shop locales

The admin panel MUST support the same `fa` and `en` locales and the same RTL/LTR rules as the public shop.

#### Scenario: Admin opens the panel in Farsi

- **WHEN** an admin uses the admin panel with locale `fa`
- **THEN** admin chrome is Farsi and RTL

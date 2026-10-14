# Spec Delta

## ADDED Requirements

### Requirement: Sign-in UI matches Figma Sign-in dialog

The shared sign-in experience MUST use the Figma Sign-in dialog component variants for phone entry, code entry, wrong code, expired code, and too many attempts. The dialog MUST support both `fa` and `en` locales and RTL/LTR per the internationalization spec.

#### Scenario: Guest opens sign-in

- **WHEN** a guest opens sign-in
- **THEN** the Sign-in dialog phone variant is shown

#### Scenario: Code is wrong

- **WHEN** a user submits a wrong OTP while attempts remain
- **THEN** the wrong-code Sign-in dialog variant is shown

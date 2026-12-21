#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include <memory>
#include <vector>
#include "PluginProcessor.h"

enum class SplitSheetTheme
{
    bronze = 1,
    paperThin,
    denim,
    soft,
    speakeasy,
    plush,
    midnight,
    neon,
    electric,
    blueprint,
    royal,
    walnut
};

struct SplitSheetThemePalette
{
    juce::Colour background;
    juce::Colour panel;
    juce::Colour section;
    juce::Colour card;
    juce::Colour field;
    juce::Colour fieldOutline;
    juce::Colour accent;
    juce::Colour success;
    juce::Colour warning;
    juce::Colour error;
    juce::Colour neutral;
    juce::Colour primaryText;
    juce::Colour secondaryText;
    juce::Colour placeholder;
    juce::Colour fieldText;
    float textureOpacity = 0.16f;
};

class SplitSheetStudioEditor final : public juce::AudioProcessorEditor,
                                     private juce::Button::Listener
{
public:
    explicit SplitSheetStudioEditor(SplitSheetStudioProcessor&);
    ~SplitSheetStudioEditor() override;

    void paint(juce::Graphics&) override;
    void resized() override;

private:
    enum class Step
    {
        song,
        contributors,
        review
    };

    class PaintedComponent;
    class PremiumLookAndFeel;
    class SignaturePad;

    struct ContributorRow
    {
        std::unique_ptr<juce::Label> titleLabel;
        std::unique_ptr<juce::ComboBox> savedCollaborator;
        std::unique_ptr<juce::TextEditor> legalName;
        std::unique_ptr<juce::TextEditor> stageName;
        std::unique_ptr<juce::ComboBox> role;
        std::unique_ptr<juce::TextEditor> address;
        std::unique_ptr<juce::TextEditor> phone;
        std::unique_ptr<juce::TextEditor> email;
        std::unique_ptr<juce::TextEditor> pro;
        std::unique_ptr<juce::TextEditor> ipi;
        std::unique_ptr<juce::TextEditor> publisherName;
        std::unique_ptr<juce::TextEditor> publisherIpi;
        std::unique_ptr<juce::TextEditor> writerShare;
        std::unique_ptr<juce::TextEditor> publisherShare;
        std::unique_ptr<juce::TextEditor> typedSignatureName;
        std::unique_ptr<juce::Label> signatureLabel;
        std::unique_ptr<SignaturePad> signaturePad;
        std::unique_ptr<juce::TextButton> clearSignatureButton;
        std::unique_ptr<juce::TextButton> removeButton;
    };

    void buttonClicked(juce::Button*) override;

    void buildContributorRow();
    void removeContributorRow(int index);
    void refreshViewState();
    void restoreSessionIfNeeded();
    void checkForUpdates();
    void runLogin();
    void submitSplitSheet();
    void updateStatus(juce::String message, juce::Colour colour);
    void setBusy(bool busy);
    void switchStep(Step step);
    void updateStepButtons();
    void updateContributorTitles();
    void refreshContributorCanvas();
    void refreshRecipientButtons();
    void refreshReviewSummary();
    void refreshSubmitState();
    void resetForm();
    void applyEvenSplits();
    void applyProducerFiftySplits();
    void applyAutoBalanceSplits();
    void loadCollaboratorRoster();
    void copyLastSessionCrew();
    void applyCollaboratorProfile(int rowIndex, int profileId);
    void populateSavedCollaboratorCombo(juce::ComboBox& combo);
    bool collaboratorMatchesFilter(const SplitSheetApiClient::CollaboratorProfile& profile) const;
    void showQrDialog(const juce::String& qrDataUrl, const juce::String& qrUrl);
    juce::String validationMessage() const;
    juce::var buildSubmissionPayload() const;
    juce::StringArray collectRecipientEmails() const;
    double writerTotal() const;
    double publisherTotal() const;
    bool isAuthenticated() const;
    void populateSignedInDefaults();
    void applyTheme(SplitSheetTheme theme, bool persist);
    void restyleControls();
    void maybeGenerateBackendScreenshots();
    void populateDemoScreenshotState();
    void writeCurrentStepScreenshot(const juce::File& outputFile, int width, int height);

    SplitSheetStudioProcessor& processor;
    SplitSheetTheme currentTheme = SplitSheetTheme::bronze;
    SplitSheetThemePalette palette;
    std::unique_ptr<PremiumLookAndFeel> premiumLookAndFeel;

    juce::Label titleLabel;
    juce::Label subtitleLabel;
    juce::Label statusLabel;
    juce::Label statusBadgeLabel;
    juce::Label baseUrlLabel;
    juce::Label emailLabel;
    juce::Label passwordLabel;
    juce::Label welcomeLabel;
    juce::Label songTitleLabel;
    juce::Label alternateTitleLabel;
    juce::Label dateLabel;
    juce::Label sessionLocationLabel;
    juce::Label iswcLabel;
    juce::Label isrcLabel;
    juce::Label notesLabel;
    juce::Label contributorsLabel;
    juce::Label contributorsHintLabel;
    juce::Label totalsLabel;
    juce::Label recipientsLabel;
    juce::Label additionalRecipientsLabel;
    juce::Label agreementsLabel;
    juce::Label reviewSummaryTitleLabel;
    juce::TextEditor reviewSummaryLabel;
    juce::Label validationLabel;
    juce::Label updateNoticeLabel;

    juce::TextEditor baseUrlEditor;
    juce::TextEditor emailEditor;
    juce::TextEditor passwordEditor;
    juce::TextEditor songTitleEditor;
    juce::TextEditor alternateTitleEditor;
    juce::TextEditor dateEditor;
    juce::TextEditor sessionLocationEditor;
    juce::TextEditor iswcEditor;
    juce::TextEditor isrcEditor;
    juce::TextEditor notesEditor;
    juce::TextEditor additionalRecipientOneEditor;
    juce::TextEditor additionalRecipientTwoEditor;
    juce::TextEditor rosterFilterEditor;

    juce::ToggleButton inviteToggle;
    juce::ToggleButton supersedesPreviousToggle;
    juce::ToggleButton allPartiesAgreeToggle;

    juce::TextButton readyButton { "Check Connection" };
    juce::TextButton loginButton { "Sign In" };
    juce::TextButton createAccountButton { "Create Account" };
    juce::TextButton forgotPasswordButton { "Forgot Password" };
    juce::TextButton updateDownloadButton { "Download Update" };
    juce::TextButton songStepButton { "1 Song" };
    juce::TextButton contributorsStepButton { "2 Contributors" };
    juce::TextButton reviewStepButton { "3 Review & Submit" };
    juce::TextButton addContributorButton { "Add Contributor" };
    juce::TextButton setEqualSplitsButton { "Split Evenly" };
    juce::TextButton producerFiftyButton { "50% Producer / Rest" };
    juce::TextButton autoBalanceButton { "Auto-Balance 100%" };
    juce::TextButton copyLastCrewButton { "Copy Last Crew" };
    juce::TextButton brandingSettingsButton { "Studio Branding" };
    juce::TextButton nextStepButton { "Next" };
    juce::TextButton submitButton { "Send Split Sheet" };
    juce::ComboBox themeSelector;
    std::vector<SplitSheetApiClient::CollaboratorProfile> savedCollaborators;
    juce::String lastQrUrl;
    juce::String lastQrDataUrl;
    juce::String lastSubmittedId;

    juce::Viewport contributorsViewport;
    std::unique_ptr<PaintedComponent> contributorsCanvas;
    juce::Viewport reviewViewport;
    std::unique_ptr<PaintedComponent> reviewCanvas;

    std::vector<std::unique_ptr<ContributorRow>> contributorRows;
    std::vector<juce::Rectangle<int>> contributorCardBounds;
    std::vector<std::unique_ptr<juce::ToggleButton>> recipientButtons;
    std::vector<bool> recipientSelections;

    Step currentStep = Step::song;
    bool restoringSession = false;
    bool updateAvailable = false;
    bool backendScreenshotMode = false;
    bool backendScreenshotQueued = false;
    juce::String updateDownloadUrl;
    juce::File backendScreenshotDir;
};

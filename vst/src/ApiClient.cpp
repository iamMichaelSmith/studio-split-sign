#include "ApiClient.h"
#include <thread>

namespace
{
    juce::String readStream(juce::InputStream& stream)
    {
        return stream.readEntireStreamAsString();
    }

    SplitSheetApiClient::LoginResponse parseLoginResponse(const juce::var& response)
    {
        SplitSheetApiClient::LoginResponse result;

        if (auto* object = response.getDynamicObject())
        {
            result.ok = object->getProperty("ok");
            result.accessToken = object->getProperty("accessToken").toString();
            result.refreshToken = object->getProperty("refreshToken").toString();

            if (auto userVar = object->getProperty("user"); userVar.isObject())
            {
                if (auto* userObject = userVar.getDynamicObject())
                {
                    result.userEmail = userObject->getProperty("email").toString();
                    result.displayName = userObject->getProperty("displayName").toString();
                }
            }

            result.errorMessage = object->getProperty("error").toString();
        }

        return result;
    }

    template <typename Callback>
    void runJsonPostRequest(juce::String endpoint,
                            juce::String requestBody,
                            juce::String extraHeaders,
                            Callback callback)
    {
        std::thread([endpoint = std::move(endpoint),
                     requestBody = std::move(requestBody),
                     extraHeaders = std::move(extraHeaders),
                     callback = std::move(callback)]() mutable
        {
            juce::var parsedResponse;
            juce::String fallbackError;

            try
            {
                auto stream = juce::URL(endpoint)
                                  .withPOSTData(requestBody)
                                  .createInputStream(juce::URL::InputStreamOptions(juce::URL::ParameterHandling::inAddress)
                                                         .withConnectionTimeoutMs(5000)
                                                         .withExtraHeaders(extraHeaders));

                if (stream != nullptr)
                    parsedResponse = juce::JSON::parse(readStream(*stream));
                else
                    fallbackError = "Request failed";
            }
            catch (...)
            {
                fallbackError = "Request failed";
            }

            juce::MessageManager::callAsync([callback = std::move(callback),
                                             parsedResponse,
                                             fallbackError]() mutable
            {
                callback(parsedResponse, fallbackError);
            });
        }).detach();
    }
}

void SplitSheetApiClient::setBaseUrl(juce::String newBaseUrl)
{
    baseUrl = trimTrailingSlash(newBaseUrl.trim());
}

juce::String SplitSheetApiClient::getBaseUrl() const
{
    return baseUrl;
}

void SplitSheetApiClient::fetchReady(ReadyCallback callback) const
{
    const auto endpoint = baseUrl + "/api/ready";

    std::thread([endpoint, callback = std::move(callback)]() mutable
    {
        ReadyResponse result;

        try
        {
            juce::URL url(endpoint);
            auto stream = url.createInputStream(juce::URL::InputStreamOptions(juce::URL::ParameterHandling::inAddress)
                                                    .withConnectionTimeoutMs(5000));

            if (stream != nullptr)
            {
                const auto payload = juce::JSON::parse(readStream(*stream));
                if (auto* object = payload.getDynamicObject())
                {
                    result.ok = object->getProperty("ok");
                    result.baseUrl = object->getProperty("baseUrl").toString();
                    result.dbProvider = object->getProperty("dbProvider").toString();
                }
            }
        }
        catch (...) {}

        dispatchToMessageThread([callback = std::move(callback), result]() mutable
        {
            callback(result);
        });
    }).detach();
}

void SplitSheetApiClient::login(juce::String email, juce::String password, LoginCallback callback) const
{
    const auto endpoint = baseUrl + "/api/auth/login";
    juce::DynamicObject::Ptr bodyObject = new juce::DynamicObject();
    bodyObject->setProperty("email", email);
    bodyObject->setProperty("password", password);

    runJsonPostRequest(endpoint,
                       juce::JSON::toString(juce::var(bodyObject.get())),
                       "Content-Type: application/json\r\n",
                       [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                       {
                           auto result = parseLoginResponse(response);
                           if (!result.ok && result.errorMessage.isEmpty())
                               result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Sign in failed";
                           callback(result);
                       });
}

void SplitSheetApiClient::refreshSession(juce::String refreshToken, LoginCallback callback) const
{
    const auto endpoint = baseUrl + "/api/auth/refresh";
    juce::DynamicObject::Ptr bodyObject = new juce::DynamicObject();
    bodyObject->setProperty("refreshToken", refreshToken);

    runJsonPostRequest(endpoint,
                       juce::JSON::toString(juce::var(bodyObject.get())),
                       "Content-Type: application/json\r\n",
                       [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                       {
                           auto result = parseLoginResponse(response);
                           if (!result.ok && result.errorMessage.isEmpty())
                               result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Session restore failed";
                           callback(result);
                       });
}

void SplitSheetApiClient::logout(juce::String refreshToken, std::function<void()> callback) const
{
    const auto endpoint = baseUrl + "/api/auth/logout";
    juce::DynamicObject::Ptr bodyObject = new juce::DynamicObject();
    bodyObject->setProperty("refreshToken", refreshToken);

    runJsonPostRequest(endpoint,
                       juce::JSON::toString(juce::var(bodyObject.get())),
                       "Content-Type: application/json\r\n",
                       [callback = std::move(callback)](juce::var, juce::String) mutable
                       {
                           callback();
                       });
}

void SplitSheetApiClient::createSplitSheet(juce::String accessToken, juce::var payload, SplitSheetCallback callback) const
{
    const auto endpoint = baseUrl + "/api/split-sheets";
    const auto requestBody = juce::JSON::toString(payload);
    const auto headers = "Content-Type: application/json\r\nAuthorization: Bearer " + accessToken + "\r\n";

    runJsonPostRequest(endpoint,
                       requestBody,
                       headers,
                       [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                       {
                           SplitSheetResponse result;
                           if (auto* object = response.getDynamicObject())
                           {
                               result.ok = object->getProperty("ok");
                               result.errorMessage = object->getProperty("error").toString();

                               if (auto splitSheetVar = object->getProperty("splitSheet"); splitSheetVar.isObject())
                               {
                                   if (auto* splitSheetObject = splitSheetVar.getDynamicObject())
                                   {
                                       result.splitSheetId = splitSheetObject->getProperty("id").toString();
                                       result.songTitle = splitSheetObject->getProperty("songTitle").toString();
                                       result.status = splitSheetObject->getProperty("status").toString();
                                   }
                               }

                               if (auto qrVar = object->getProperty("qr"); qrVar.isObject())
                               {
                                   if (auto* qrObject = qrVar.getDynamicObject())
                                   {
                                       result.qrUrl = qrObject->getProperty("url").toString();
                                       result.qrDataUrl = qrObject->getProperty("qrDataUrl").toString();
                                   }
                               }
                           }

                           if (!result.ok && result.errorMessage.isEmpty())
                               result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Save failed";

                           callback(result);
                       });
}

namespace
{
    SplitSheetApiClient::CollaboratorProfile parseCollaborator(const juce::var& item)
    {
        SplitSheetApiClient::CollaboratorProfile profile;
        if (auto* object = item.getDynamicObject())
        {
            profile.id = object->getProperty("id").toString();
            profile.legalName = object->getProperty("legalName").toString();
            profile.stageName = object->getProperty("stageName").toString();
            profile.role = object->getProperty("role").toString();
            profile.address = object->getProperty("address").toString();
            profile.phone = object->getProperty("phone").toString();
            profile.email = object->getProperty("email").toString();
            profile.pro = object->getProperty("pro").toString();
            profile.ipi = object->getProperty("ipi").toString();
            profile.publisherName = object->getProperty("publisherName").toString();
            profile.publisherIpi = object->getProperty("publisherIpi").toString();
        }
        return profile;
    }

    void runAuthedGet(juce::String endpoint, juce::String accessToken, std::function<void(juce::var, juce::String)> callback)
    {
        std::thread([endpoint = std::move(endpoint),
                     accessToken = std::move(accessToken),
                     callback = std::move(callback)]() mutable
        {
            juce::var parsedResponse;
            juce::String fallbackError;
            try
            {
                const juce::String headers = "Authorization: Bearer " + accessToken + "\r\nAccept: application/json\r\n";
                auto stream = juce::URL(endpoint)
                                  .createInputStream(juce::URL::InputStreamOptions(juce::URL::ParameterHandling::inAddress)
                                                         .withConnectionTimeoutMs(5000)
                                                         .withExtraHeaders(headers));
                if (stream != nullptr)
                    parsedResponse = juce::JSON::parse(readStream(*stream));
                else
                    fallbackError = "Request failed";
            }
            catch (...)
            {
                fallbackError = "Request failed";
            }

            juce::MessageManager::callAsync([callback = std::move(callback), parsedResponse, fallbackError]() mutable
            {
                callback(parsedResponse, fallbackError);
            });
        }).detach();
    }
}

void SplitSheetApiClient::fetchCollaborators(juce::String accessToken, CollaboratorsCallback callback) const
{
    runAuthedGet(baseUrl + "/api/collaborators", accessToken,
                 [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                 {
                     CollaboratorsResponse result;
                     if (auto* object = response.getDynamicObject())
                     {
                         result.ok = object->getProperty("ok");
                         result.enabled = object->getProperty("enabled");
                         result.errorMessage = object->getProperty("error").toString();
                         if (auto profilesVar = object->getProperty("profiles"); profilesVar.isArray())
                         {
                             for (const auto& item : *profilesVar.getArray())
                                 result.profiles.push_back(parseCollaborator(item));
                         }
                     }
                     if (!result.ok && result.errorMessage.isEmpty())
                         result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Could not load collaborators";
                     callback(result);
                 });
}

void SplitSheetApiClient::fetchLastCrew(juce::String accessToken, LastCrewCallback callback) const
{
    runAuthedGet(baseUrl + "/api/collaborators/last-crew", accessToken,
                 [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                 {
                     LastCrewResponse result;
                     if (auto* object = response.getDynamicObject())
                     {
                         result.ok = object->getProperty("ok");
                         result.enabled = object->getProperty("enabled");
                         result.songTitle = object->getProperty("songTitle").toString();
                         result.submissionId = object->getProperty("submissionId").toString();
                         result.errorMessage = object->getProperty("error").toString();
                         if (auto contributorsVar = object->getProperty("contributors"); contributorsVar.isArray())
                         {
                             for (const auto& item : *contributorsVar.getArray())
                             {
                                 result.contributors.push_back(parseCollaborator(item));
                                 if (auto* contributor = item.getDynamicObject())
                                 {
                                     result.writerShares.push_back(static_cast<double>(contributor->getProperty("writerShare")));
                                     result.publisherShares.push_back(static_cast<double>(contributor->getProperty("publisherShare")));
                                     result.masterShares.push_back(static_cast<double>(contributor->getProperty("masterShare")));
                                 }
                             }
                         }
                     }
                     if (!result.ok && result.errorMessage.isEmpty())
                         result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Could not load last crew";
                     callback(result);
                 });
}

void SplitSheetApiClient::fetchSplitSheetQr(juce::String accessToken, juce::String splitSheetId, QrCallback callback) const
{
    runAuthedGet(baseUrl + "/api/split-sheets/" + juce::URL::addEscapeChars(splitSheetId, true) + "/qr", accessToken,
                 [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                 {
                     QrResponse result;
                     if (auto* object = response.getDynamicObject())
                     {
                         result.ok = object->getProperty("ok");
                         result.url = object->getProperty("url").toString();
                         result.qrDataUrl = object->getProperty("qrDataUrl").toString();
                         result.expiresAt = object->getProperty("expiresAt").toString();
                         result.songTitle = object->getProperty("songTitle").toString();
                         result.status = object->getProperty("status").toString();
                         result.pendingCount = static_cast<int>(object->getProperty("pendingCount"));
                         result.errorMessage = object->getProperty("error").toString();
                     }
                     if (!result.ok && result.errorMessage.isEmpty())
                         result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Could not load QR code";
                     callback(result);
                 });
}

void SplitSheetApiClient::fetchBranding(juce::String accessToken, BrandingCallback callback) const
{
    runAuthedGet(baseUrl + "/api/account/branding", accessToken,
                 [callback = std::move(callback)](juce::var response, juce::String fallbackError) mutable
                 {
                     BrandingResponse result;
                     if (auto* object = response.getDynamicObject())
                     {
                         result.ok = object->getProperty("ok");
                         result.studioBrandingEnabled = object->getProperty("studioBrandingEnabled");
                         result.hasLogo = object->getProperty("hasLogo");
                         result.logoUrl = object->getProperty("logoUrl").toString();
                         result.errorMessage = object->getProperty("error").toString();
                     }
                     if (!result.ok && result.errorMessage.isEmpty())
                         result.errorMessage = fallbackError.isNotEmpty() ? fallbackError : "Could not load branding";
                     callback(result);
                 });
}

void SplitSheetApiClient::fetchPluginUpdate(juce::String currentVersion, PluginUpdateCallback callback) const
{
    const auto endpoint = baseUrl + "/api/plugin/update?currentVersion=" + juce::URL::addEscapeChars(currentVersion, true);

    std::thread([endpoint, callback = std::move(callback)]() mutable
    {
        PluginUpdateResponse result;

        try
        {
            juce::URL url(endpoint);
            auto stream = url.createInputStream(juce::URL::InputStreamOptions(juce::URL::ParameterHandling::inAddress)
                                                    .withConnectionTimeoutMs(5000));

            if (stream != nullptr)
            {
                const auto payload = juce::JSON::parse(readStream(*stream));
                if (auto* object = payload.getDynamicObject())
                {
                    result.ok = object->getProperty("ok");
                    result.updateAvailable = object->getProperty("updateAvailable");
                    result.updateRequired = object->getProperty("updateRequired");
                    result.latestVersion = object->getProperty("latestVersion").toString();
                    result.minimumSupportedVersion = object->getProperty("minimumSupportedVersion").toString();
                    result.downloadUrl = object->getProperty("downloadUrl").toString();
                    result.releaseNotesUrl = object->getProperty("releaseNotesUrl").toString();
                    result.message = object->getProperty("message").toString();
                    result.errorMessage = object->getProperty("error").toString();
                }
            }
            else
            {
                result.errorMessage = "Update check unavailable";
            }
        }
        catch (...)
        {
            result.errorMessage = "Update check unavailable";
        }

        dispatchToMessageThread([callback = std::move(callback), result]() mutable
        {
            callback(result);
        });
    }).detach();
}

juce::String SplitSheetApiClient::trimTrailingSlash(juce::String value)
{
    while (value.endsWithChar('/'))
        value = value.dropLastCharacters(1);

    return value;
}

void SplitSheetApiClient::dispatchToMessageThread(std::function<void()> fn)
{
    juce::MessageManager::callAsync([fn = std::move(fn)]() mutable
    {
        fn();
    });
}

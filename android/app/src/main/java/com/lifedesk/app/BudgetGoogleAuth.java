package com.lifedesk.app;

import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.FirebaseApp;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;

@CapacitorPlugin(name = "BudgetGoogleAuth")
public class BudgetGoogleAuth extends Plugin {
    private CancellationSignal signInRequest;

    @PluginMethod
    public void signIn(PluginCall call) {
        getActivity().runOnUiThread(() -> chooseAccount(call));
    }

    private void chooseAccount(PluginCall call) {
        int webClientId = getContext().getResources().getIdentifier("default_web_client_id", "string", getContext().getPackageName());
        if (webClientId == 0 || FirebaseApp.getApps(getContext()).isEmpty()
            || !"sms-budget-app".equals(FirebaseApp.getInstance().getOptions().getProjectId())) {
            call.reject("Google sign-in is not configured for this build.");
            return;
        }
        if (signInRequest != null) {
            call.reject("A Google sign-in request is already open.");
            return;
        }
        var option = new GetSignInWithGoogleOption.Builder(getContext().getString(webClientId)).build();
        var request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        signInRequest = new CancellationSignal();
        CredentialManager.create(getActivity()).getCredentialAsync(
            getActivity(), request, signInRequest, ContextCompat.getMainExecutor(getActivity()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse result) {
                    exchangeCredential(call, result.getCredential());
                }

                @Override
                public void onError(GetCredentialException error) {
                    signInRequest = null;
                    if (error instanceof GetCredentialCancellationException) {
                        call.reject("Google sign-in cancelled.", "CANCELLED");
                    } else {
                        call.reject("Google sign-in could not open. Check the device's Google account and connection.");
                    }
                }
            }
        );
    }

    private void exchangeCredential(PluginCall call, Credential credential) {
        if (!(credential instanceof CustomCredential custom)
            || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(custom.getType())) {
            signInRequest = null;
            call.reject("Google did not return an account credential.");
            return;
        }

        String googleToken;
        try {
            googleToken = GoogleIdTokenCredential.createFrom(custom.getData()).getIdToken();
        } catch (IllegalArgumentException error) {
            signInRequest = null;
            call.reject("Google returned an invalid account credential.");
            return;
        }

        FirebaseAuth auth = FirebaseAuth.getInstance();
        auth.signInWithCredential(GoogleAuthProvider.getCredential(googleToken, null)).addOnCompleteListener(task -> {
            FirebaseUser user = task.isSuccessful() ? task.getResult().getUser() : null;
            if (user == null) {
                finish(auth);
                call.reject("Firebase could not sign in to the old Budget project.");
                return;
            }
            user.getIdToken(false).addOnCompleteListener(tokenTask -> {
                String token = tokenTask.isSuccessful() ? tokenTask.getResult().getToken() : null;
                finish(auth);
                if (token == null) {
                    call.reject("Firebase could not authorize the Firestore lookup.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("uid", user.getUid());
                result.put("idToken", token);
                call.resolve(result);
            });
        });
    }

    private void finish(FirebaseAuth auth) {
        auth.signOut();
        signInRequest = null;
    }

    @Override
    protected void handleOnDestroy() {
        if (signInRequest != null) signInRequest.cancel();
        super.handleOnDestroy();
    }
}

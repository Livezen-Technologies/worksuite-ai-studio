<?php

namespace App\Services;

use RuntimeException;

/** A refused step of "Continue with WorkSuite ID" (SSO Phase C): a short reason code, a readable message, an HTTP status. */
class CustomerSsoException extends RuntimeException
{
    public function __construct(public readonly string $reason, string $message, public readonly int $status = 400)
    {
        parent::__construct($message, $status);
    }
}

// Generated from a live Qoder CN `model/list` response (2026-12).
// Used only when the upstream catalog cannot be fetched.
export const FALLBACK_RAW_MODELS = [
  {
    "key": "auto",
    "display_name": "Auto",
    "enable": true,
    "is_default": true,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.3,
    "max_input_tokens": 200000,
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "fast",
    "display_name": "Fast",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.6,
    "max_input_tokens": 200000,
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "qmodel_latest",
    "display_name": "Qwen4-Max",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.4,
    "max_input_tokens": 1000000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "xhigh": {},
          "high": {
            "is_default": true
          },
          "low": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "qmodel_38max",
    "display_name": "Qwen3.8-Max",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.2,
    "max_input_tokens": 180000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "xhigh": {},
          "low": {},
          "medium": {
            "is_default": true
          }
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "qfmodel",
    "display_name": "Qwen3.8-Flash",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.04,
    "max_input_tokens": 180000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "xhigh": {},
          "low": {},
          "medium": {
            "is_default": true
          }
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "mmodel_latest",
    "display_name": "MiniMax-M4",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.16,
    "max_input_tokens": 180000,
    "thinking_config": {
      "enabled": {
        "efforts": {
          "xhigh": {
            "is_default": true
          },
          "high": {},
          "low": {},
          "max": {},
          "medium": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "jmodel",
    "display_name": "Step-5",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.18,
    "max_input_tokens": 1000000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "xhigh": {
            "is_default": true
          },
          "high": {},
          "max": {},
          "low": {},
          "medium": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "dmodel",
    "display_name": "DeepSeek-V4-Pro",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.5,
    "max_input_tokens": 96000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "high": {},
          "max": {
            "is_default": true
          }
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "dfmodel",
    "display_name": "DeepSeek-Flash",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": false,
    "price_factor": 0.1,
    "max_input_tokens": 180000,
    "thinking_config": {
      "disabled": {
        "description": "Disable thinking"
      },
      "enabled": {
        "description": "Enable thinking",
        "efforts": {
          "high": {
            "is_default": true
          },
          "max": {},
          "low": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "gmodel_latest",
    "display_name": "GLM-5.4",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.8,
    "max_input_tokens": 180000,
    "thinking_config": {
      "enabled": {
        "efforts": {
          "high": {
            "is_default": true
          },
          "low": {},
          "max": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "gmodel",
    "display_name": "GLM-5.3",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.8,
    "max_input_tokens": 180000,
    "thinking_config": {
      "enabled": {
        "efforts": {
          "high": {
            "is_default": true
          },
          "low": {},
          "max": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "gfmodel",
    "display_name": "GLM-5.3-Flash",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.1,
    "max_input_tokens": 1000000,
    "thinking_config": {
      "enabled": {
        "efforts": {
          "high": {},
          "max": {
            "is_default": true
          }
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "kmodel_latest",
    "display_name": "Kimi-K3.1-Pro",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": false,
    "is_free": false,
    "price_factor": 1,
    "max_input_tokens": 180000,
    "thinking_config": {
      "enabled": {
        "description": "Enable thinking",
        "efforts": {
          "high": {
            "is_default": true
          },
          "low": {},
          "max": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "mmodel",
    "display_name": "MiniMax-M3.1-Flash",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "price_factor": 0.1,
    "max_input_tokens": 180000,
    "thinking_config": {
      "enabled": {
        "description": "Enable thinking",
        "efforts": {
          "xhigh": {
            "is_default": true
          },
          "high": {},
          "low": {},
          "max": {},
          "medium": {}
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  },
  {
    "key": "xmodel",
    "display_name": "MiMo-V2.6-Pro",
    "enable": true,
    "is_default": false,
    "is_vl": true,
    "is_reasoning": true,
    "is_free": false,
    "price_factor": 0.1,
    "max_input_tokens": 1000000,
    "thinking_config": {
      "disabled": {},
      "enabled": {
        "efforts": {
          "high": {},
          "low": {},
          "medium": {
            "is_default": true
          }
        },
        "is_default": true
      }
    },
    "context_config": {
      "1M": {
        "token_count": 1000000
      },
      "200K": {
        "token_count": 200000,
        "is_default": true
      },
      "400K": {
        "token_count": 400000
      }
    }
  }
];

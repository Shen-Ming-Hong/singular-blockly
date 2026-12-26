# Worked examples

Both files load as they are. New blocks need unique `id` values; ids inside small child blocks may be left out.

## Variable, comparison, if / else if / else

Read A3 into `temp`; over 800 turns only pin 4 on, over 500 turns only pin 5 on, otherwise both off.

```json
{
 "board": "uno",
 "workspace": {
  "blocks": {
   "languageVersion": 0,
   "blocks": [
    {
     "type": "arduino_setup_loop",
     "id": "main-1",
     "x": 40,
     "y": 40,
     "deletable": false,
     "inputs": {
      "LOOP": {
       "block": {
        "type": "variables_set",
        "id": "set-temp",
        "fields": {
         "VAR": {
          "id": "var-temp"
         }
        },
        "inputs": {
         "VALUE": {
          "block": {
           "type": "arduino_analog_read",
           "fields": {
            "PIN": "A3"
           }
          }
         }
        },
        "next": {
         "block": {
          "type": "controls_if",
          "id": "if-temp",
          "extraState": {
           "elseIfCount": 1,
           "hasElse": true
          },
          "inputs": {
           "IF0": {
            "block": {
             "type": "logic_compare",
             "fields": {
              "OP": "GT"
             },
             "inputs": {
              "A": {
               "block": {
                "type": "variables_get",
                "fields": {
                 "VAR": {
                  "id": "var-temp"
                 }
                }
               }
              },
              "B": {
               "shadow": {
                "type": "math_number",
                "fields": {
                 "NUM": 800
                }
               }
              }
             }
            }
           },
           "DO0": {
            "block": {
             "type": "arduino_digital_write",
             "fields": {
              "PIN": "4"
             },
             "inputs": {
              "VALUE": {
               "shadow": {
                "type": "arduino_level",
                "fields": {
                 "LEVEL": "HIGH"
                }
               }
              }
             },
             "next": {
              "block": {
               "type": "arduino_digital_write",
               "fields": {
                "PIN": "5"
               },
               "inputs": {
                "VALUE": {
                 "shadow": {
                  "type": "arduino_level",
                  "fields": {
                   "LEVEL": "LOW"
                  }
                 }
                }
               }
              }
             }
            }
           },
           "IF1": {
            "block": {
             "type": "logic_compare",
             "fields": {
              "OP": "GT"
             },
             "inputs": {
              "A": {
               "block": {
                "type": "variables_get",
                "fields": {
                 "VAR": {
                  "id": "var-temp"
                 }
                }
               }
              },
              "B": {
               "shadow": {
                "type": "math_number",
                "fields": {
                 "NUM": 500
                }
               }
              }
             }
            }
           },
           "DO1": {
            "block": {
             "type": "arduino_digital_write",
             "fields": {
              "PIN": "4"
             },
             "inputs": {
              "VALUE": {
               "shadow": {
                "type": "arduino_level",
                "fields": {
                 "LEVEL": "LOW"
                }
               }
              }
             },
             "next": {
              "block": {
               "type": "arduino_digital_write",
               "fields": {
                "PIN": "5"
               },
               "inputs": {
                "VALUE": {
                 "shadow": {
                  "type": "arduino_level",
                  "fields": {
                   "LEVEL": "HIGH"
                  }
                 }
                }
               }
              }
             }
            }
           },
           "ELSE": {
            "block": {
             "type": "arduino_digital_write",
             "fields": {
              "PIN": "4"
             },
             "inputs": {
              "VALUE": {
               "shadow": {
                "type": "arduino_level",
                "fields": {
                 "LEVEL": "LOW"
                }
               }
              }
             },
             "next": {
              "block": {
               "type": "arduino_digital_write",
               "fields": {
                "PIN": "5"
               },
               "inputs": {
                "VALUE": {
                 "shadow": {
                  "type": "arduino_level",
                  "fields": {
                   "LEVEL": "LOW"
                  }
                 }
                }
               }
              }
             }
            }
           }
          },
          "next": {
           "block": {
            "type": "arduino_delay",
            "id": "wait-1",
            "fields": {
             "TIME": 200
            }
           }
          }
         }
        }
       }
      }
     }
    }
   ]
  },
  "variables": [
   {
    "name": "temp",
    "id": "var-temp"
   }
  ]
 }
}
```

## A function with a parameter, and a loop

`beep(times)` turns pin 6 on and off `times` times. The loop calls it with 3.

```json
{
 "board": "uno",
 "workspace": {
  "blocks": {
   "languageVersion": 0,
   "blocks": [
    {
     "type": "arduino_setup_loop",
     "id": "main-1",
     "x": 40,
     "y": 40,
     "deletable": false,
     "inputs": {
      "LOOP": {
       "block": {
        "type": "arduino_function_call",
        "id": "call-beep",
        "extraState": {
         "version": 1,
         "name": "beep",
         "arguments": [
          "times"
         ],
         "argumentTypes": [
          "int"
         ]
        },
        "inputs": {
         "ARG0": {
          "shadow": {
           "type": "math_number",
           "fields": {
            "NUM": 3
           }
          }
         }
        }
       }
      }
     }
    },
    {
     "type": "arduino_function",
     "id": "fn-beep",
     "x": 460,
     "y": 40,
     "extraState": {
      "version": 1,
      "arguments": [
       "times"
      ],
      "argumentTypes": [
       "int"
      ]
     },
     "fields": {
      "NAME": "beep"
     },
     "inputs": {
      "STACK": {
       "block": {
        "type": "controls_repeat_ext",
        "id": "rep-1",
        "inputs": {
         "TIMES": {
          "block": {
           "type": "variables_get",
           "fields": {
            "VAR": {
             "id": "var-times"
            }
           }
          }
         },
         "DO": {
          "block": {
           "type": "arduino_digital_write",
           "fields": {
            "PIN": "6"
           },
           "inputs": {
            "VALUE": {
             "shadow": {
              "type": "arduino_level",
              "fields": {
               "LEVEL": "HIGH"
              }
             }
            }
           },
           "next": {
            "block": {
             "type": "arduino_delay",
             "fields": {
              "TIME": 100
             },
             "next": {
              "block": {
               "type": "arduino_digital_write",
               "fields": {
                "PIN": "6"
               },
               "inputs": {
                "VALUE": {
                 "shadow": {
                  "type": "arduino_level",
                  "fields": {
                   "LEVEL": "LOW"
                  }
                 }
                }
               },
               "next": {
                "block": {
                 "type": "arduino_delay",
                 "fields": {
                  "TIME": 100
                 }
                }
               }
              }
             }
            }
           }
          }
         }
        }
       }
      }
     }
    }
   ]
  },
  "variables": [
   {
    "name": "times",
    "id": "var-times"
   }
  ]
 }
}
```
